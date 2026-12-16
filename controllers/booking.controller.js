const prisma = require("../config/db");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const parseId = require("../utils/parseId");
const { sendSuccess } = require("../utils/apiResponse");
const { getPagination, buildPage } = require("../utils/pagination");
const { toBooking } = require("../utils/serializers");
const { bookingInclude } = require("../utils/includes");
const { notify } = require("../services/notification.service");
const { releaseSlot, markSlotBooked, assertSlotAvailable } = require("../services/booking.service");
const { captureEscrowForBooking } = require("../services/escrow.service");
const { writeLedger } = require("../services/ledger.service");

const STATUSES = ["PENDING", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

const TRANSITIONS = {
  buyer: { PENDING: ["CANCELLED"], CONFIRMED: ["CANCELLED"], IN_PROGRESS: ["CANCELLED"] },
  seller: {
    PENDING: ["CANCELLED", "CONFIRMED"],
    CONFIRMED: ["CANCELLED", "IN_PROGRESS"],
    IN_PROGRESS: [],
  },
};

const label = (status) => status.toLowerCase().replace("_", " ");

const list = asyncHandler(async (req, res) => {
  const { page, pageSize, skip, take } = getPagination(req.query, 100);
  const where = req.user.role === "buyer" ? { buyerId: req.user.id } : { sellerId: req.user.id };

  if (req.query.status) {
    const status = String(req.query.status).toUpperCase();
    if (!STATUSES.includes(status)) throw new AppError("Invalid status filter.", 400);
    where.status = status;
  }

  const [items, total] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: bookingInclude,
      orderBy: { createdAt: "desc" },
      skip,
      take,
    }),
    prisma.booking.count({ where }),
  ]);

  sendSuccess(res, buildPage(items.map((b) => toBooking(b, req.user.role)), total, page, pageSize));
});

const getOne = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Booking not found.");
  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });

  const isParty = booking && (booking.buyerId === req.user.id || booking.sellerId === req.user.id);
  if (!booking || (!isParty && req.user.role !== "admin")) {
    throw new AppError("Booking not found.", 404);
  }

  sendSuccess(res, toBooking(booking, req.user.role));
});

const create = asyncHandler(async (req, res) => {
  const { listingId, eventId, eventDate, eventTime, location, requirements, packageTier, amount } = req.body;

  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    include: { packages: true, seller: { include: { sellerProfile: true } } },
  });
  if (!listing || listing.status !== "APPROVED") throw new AppError("Service not found.", 404);
  if (!listing.seller.sellerProfile?.isVerified) {
    throw new AppError("This provider is not verified yet.", 409);
  }

  let price = listing.price;
  if (packageTier) {
    const pkg = listing.packages.find((p) => p.tier === packageTier);
    if (pkg) price = pkg.price;
  }
  if (amount) price = amount;

  const date = new Date(eventDate.includes("T") ? eventDate : `${eventDate}T12:00:00.000Z`);

  const booking = await prisma.$transaction(async (tx) => {
    await assertSlotAvailable(tx, listing.sellerId, date);

    if (eventId) {
      const event = await tx.event.findUnique({ where: { id: eventId } });
      if (!event || event.buyerId !== req.user.id) throw new AppError("Event not found.", 404);
    }

    const created = await tx.booking.create({
      data: {
        buyerId: req.user.id,
        sellerId: listing.sellerId,
        listingId: listing.id,
        eventId: eventId || null,
        eventDate: date,
        eventTime: eventTime || null,
        location: location || listing.location,
        requirements: requirements || null,
        amount: price,
        currency: listing.currency,
        status: "PENDING",
        eventPhase: "UPCOMING",
      },
      include: bookingInclude,
    });

    await writeLedger(tx, {
      bookingId: created.id,
      userId: req.user.id,
      entryType: "BOOKING_REQUEST",
      direction: "CREDIT",
      amount: Number(created.amount),
      reference: `booking-${created.id}`,
    });

    await notify(
      listing.sellerId,
      "booking",
      `New booking request for ${listing.title} on ${date.toLocaleDateString()}.`,
      tx,
    );
    return created;
  });

  sendSuccess(res, toBooking(booking, "buyer"), "Booking request submitted.", 201);
});

const updateStatus = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Booking not found.");
  const { status, note } = req.body;

  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
  const isBuyer = req.user.role === "buyer" && booking && booking.buyerId === req.user.id;
  const isSeller = req.user.role === "seller" && booking && booking.sellerId === req.user.id;
  if (!booking || (!isBuyer && !isSeller)) throw new AppError("Booking not found.", 404);

  const allowed = (TRANSITIONS[req.user.role] || {})[booking.status] || [];
  if (!allowed.includes(status)) {
    throw new AppError(`You cannot change a ${label(booking.status)} booking to ${label(status)}.`, 409);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.booking.updateMany({
      where: { id, status: booking.status },
      data: {
        status,
        ...(note ? { note } : {}),
        ...(isSeller && status === "CANCELLED" && booking.status === "PENDING"
          ? { rejectedReason: note || "Rejected by provider" }
          : {}),
        ...(status === "IN_PROGRESS" ? { eventPhase: "IN_PROGRESS" } : {}),
        ...(status === "CONFIRMED" ? { eventPhase: "UPCOMING" } : {}),
      },
    });
    if (claimed.count === 0) {
      throw new AppError("This booking was just changed. Please refresh.", 409);
    }

    if (status === "CANCELLED") {
      if (booking.payment && ["PAID", "PROCESSING"].includes(booking.payment.status)) {
        await tx.payment.update({
          where: { bookingId: id },
          data: { status: "REFUNDED", escrowState: "REFUNDED" },
        });
      }
      await releaseSlot(tx, booking);
    }

    if (status === "CONFIRMED" && booking.status === "PENDING") {
      await markSlotBooked(tx, booking.sellerId, booking.eventDate);
      await notify(booking.buyerId, "booking", `Booking #${id} was accepted. Proceed to payment.`, tx);
    }

    if (status === "CANCELLED" && booking.status === "PENDING" && isSeller) {
      await notify(booking.buyerId, "booking", `Booking #${id} was declined by the provider.`, tx);
    }

    const otherUserId = isBuyer ? booking.sellerId : booking.buyerId;
    if (!(status === "CANCELLED" && booking.status === "PENDING" && isSeller)) {
      await notify(otherUserId, "booking", `Booking #${id} is now ${label(status)}.`, tx);
    }

    return tx.booking.findUnique({ where: { id }, include: bookingInclude });
  });

  sendSuccess(res, toBooking(updated, req.user.role), "Booking updated.");
});

const requestCompletion = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Booking not found.");
  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
  if (!booking || booking.sellerId !== req.user.id) throw new AppError("Booking not found.", 404);
  if (!["CONFIRMED", "IN_PROGRESS"].includes(booking.status)) {
    throw new AppError("This booking cannot be marked complete yet.", 409);
  }
  if (booking.payment?.status !== "PAID") {
    throw new AppError("Payment must be completed before marking the event done.", 409);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.booking.updateMany({
      where: { id, sellerId: req.user.id, awaitingBuyerConfirmation: false },
      data: {
        status: "IN_PROGRESS",
        eventPhase: "AWAITING_CONFIRMATION",
        awaitingBuyerConfirmation: true,
      },
    });
    if (!claimed.count) throw new AppError("Completion was already requested.", 409);
    await notify(booking.buyerId, "booking", `Please confirm event completion for booking #${id}.`, tx);
    return tx.booking.findUnique({ where: { id }, include: bookingInclude });
  });

  sendSuccess(res, toBooking(updated, "seller"), "Waiting for customer confirmation.");
});

const confirmCompletion = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Booking not found.");
  const booking = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
  if (!booking || booking.buyerId !== req.user.id) throw new AppError("Booking not found.", 404);
  if (!booking.awaitingBuyerConfirmation) {
    throw new AppError("Provider has not marked this event ready for confirmation.", 409);
  }

  const openDispute = await prisma.dispute.count({ where: { bookingId: id, status: "OPEN" } });
  if (openDispute) throw new AppError("Resolve the open dispute before confirming completion.", 409);

  await prisma.$transaction(async (tx) => {
    const claimed = await tx.booking.updateMany({
      where: { id, buyerId: req.user.id, awaitingBuyerConfirmation: true },
      data: {
        status: "COMPLETED",
        eventPhase: "COMPLETED",
        awaitingBuyerConfirmation: false,
        buyerConfirmedAt: new Date(),
      },
    });
    if (!claimed.count) throw new AppError("Could not confirm completion. Refresh and try again.", 409);
    await notify(booking.sellerId, "booking", `Customer confirmed completion for booking #${id}.`, tx);
  });

  try {
    await captureEscrowForBooking(id);
  } catch (err) {
    console.error("Escrow release failed:", err);
    throw new AppError("Event confirmed but payout release failed. Contact support.", 500);
  }

  const fresh = await prisma.booking.findUnique({ where: { id }, include: bookingInclude });
  sendSuccess(res, toBooking(fresh, "buyer"), "Thank you. Provider payout has been initiated.");
});

module.exports = { list, getOne, create, updateStatus, requestCompletion, confirmCompletion };