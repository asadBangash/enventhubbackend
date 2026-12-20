const prisma = require("../config/db");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const parseId = require("../utils/parseId");
const { sendSuccess } = require("../utils/apiResponse");
const { notDeleted, softDeleteNow } = require("../utils/softDelete");
const { toListing, toEvent } = require("../utils/serializers");
const { listingInclude } = require("../utils/includes");
const { logAction } = require("../services/audit.service");
const { sellerName } = require("../utils/helpers");

const sellerSelect = { select: { name: true, sellerProfile: { select: { businessName: true } } } };

const findActive = (model, id, label = "Not found.") =>
  model.findFirst({ where: notDeleted({ id }) }).then((row) => {
    if (!row) throw new AppError(label, 404);
    return row;
  });

// ---------- Users ----------
const getUser = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "User not found.");
  const u = await prisma.user.findFirst({
    where: notDeleted({ id, role: { not: "admin" } }),
    include: { sellerProfile: true },
  });
  if (!u) throw new AppError("User not found.", 404);
  sendSuccess(res, {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    city: u.city,
    role: u.role,
    status: u.status,
    joined: u.createdAt.toISOString(),
    businessName: u.sellerProfile?.businessName ?? null,
    isVerified: u.sellerProfile?.isVerified ?? null,
  });
});

const updateUser = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "User not found.");
  const existing = await prisma.user.findFirst({ where: notDeleted({ id, role: { not: "admin" } }) });
  if (!existing) throw new AppError("User not found.", 404);
  if (existing.id === req.user.id) throw new AppError("You cannot edit your own account here.", 400);

  const { name, email, phone, city, status } = req.body;
  const data = {};
  if (name !== undefined) data.name = name;
  if (email !== undefined) data.email = email;
  if (phone !== undefined) data.phone = phone;
  if (city !== undefined) data.city = city;
  if (status !== undefined) data.status = status;

  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({ where: { id }, data, select: { id: true, name: true, email: true, phone: true, city: true, role: true, status: true } });
    await logAction(req.user.id, "USER_UPDATED", "User", id, u.email, tx);
    return u;
  });
  sendSuccess(res, updated, "User updated.");
});

const deleteUser = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "User not found.");
  const existing = await prisma.user.findFirst({ where: notDeleted({ id, role: { not: "admin" } }) });
  if (!existing) throw new AppError("User not found.", 404);
  if (existing.id === req.user.id) throw new AppError("You cannot delete your own account.", 400);

  const now = softDeleteNow();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { deletedAt: now, status: "suspended" } });
    await logAction(req.user.id, "USER_SOFT_DELETED", "User", id, existing.email, tx);
  });
  sendSuccess(res, { id }, "User removed.");
});

const bulkDeleteUsers = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)].filter((id) => id !== req.user.id);
  const now = softDeleteNow();
  const result = await prisma.$transaction(async (tx) => {
    const r = await tx.user.updateMany({
      where: { id: { in: ids }, role: { not: "admin" }, deletedAt: null },
      data: { deletedAt: now, status: "suspended" },
    });
    await logAction(req.user.id, "USERS_BULK_SOFT_DELETED", "User", 0, `count=${r.count}`, tx);
    return r;
  });
  sendSuccess(res, { deleted: result.count }, `${result.count} user(s) removed.`);
});

// ---------- Listings (services) ----------
const getListing = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Service not found.");
  const row = await prisma.listing.findFirst({
    where: notDeleted({ id }),
    include: listingInclude,
  });
  if (!row) throw new AppError("Service not found.", 404);
  sendSuccess(res, toListing(row));
});

const updateListing = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Service not found.");
  await findActive(prisma.listing, id, "Service not found.");
  const { title, description, price, location, status } = req.body;
  const data = {};
  if (title !== undefined) data.title = title;
  if (description !== undefined) data.description = description;
  if (price !== undefined) data.price = price;
  if (location !== undefined) data.location = location;
  if (status !== undefined) data.status = status;

  const updated = await prisma.$transaction(async (tx) => {
    const l = await tx.listing.update({ where: { id }, data, select: { id: true, title: true, status: true, price: true, location: true } });
    await logAction(req.user.id, "LISTING_UPDATED", "Listing", id, l.title, tx);
    return l;
  });
  sendSuccess(res, updated, "Service updated.");
});

const deleteListing = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Service not found.");
  const existing = await findActive(prisma.listing, id, "Service not found.");
  const now = softDeleteNow();
  await prisma.$transaction(async (tx) => {
    await tx.listing.update({ where: { id }, data: { deletedAt: now, status: "ARCHIVED" } });
    await logAction(req.user.id, "LISTING_SOFT_DELETED", "Listing", id, existing.title, tx);
  });
  sendSuccess(res, { id }, "Service removed.");
});

const bulkDeleteListings = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)];
  const now = softDeleteNow();
  const result = await prisma.listing.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: now, status: "ARCHIVED" },
  });
  sendSuccess(res, { deleted: result.count }, `${result.count} service(s) removed.`);
});

// ---------- Bookings ----------
const bookingDetail = (b) => ({
  id: b.id,
  buyerId: b.buyerId,
  sellerId: b.sellerId,
  listingId: b.listingId,
  eventId: b.eventId,
  buyer: b.buyer?.name,
  seller: b.seller ? sellerName(b.seller) : null,
  service: b.listing?.title ?? null,
  event: b.event?.name ?? null,
  amount: Number(b.amount),
  status: b.status,
  eventDate: b.eventDate ? b.eventDate.toISOString() : null,
  note: b.requirements ?? null,
  paymentStatus: b.payment?.status ?? "NONE",
  createdAt: b.createdAt.toISOString(),
});

const getBooking = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Booking not found.");
  const b = await prisma.booking.findFirst({
    where: notDeleted({ id }),
    include: {
      buyer: { select: { name: true } },
      seller: sellerSelect,
      listing: { select: { title: true } },
      event: { select: { name: true } },
      payment: true,
    },
  });
  if (!b) throw new AppError("Booking not found.", 404);
  sendSuccess(res, bookingDetail(b));
});

const updateBooking = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Booking not found.");
  await findActive(prisma.booking, id, "Booking not found.");
  const { status, amount, note } = req.body;
  const data = {};
  if (status !== undefined) data.status = status;
  if (amount !== undefined) data.amount = amount;
  if (note !== undefined) data.requirements = note;

  const b = await prisma.$transaction(async (tx) => {
    const row = await tx.booking.update({
      where: { id },
      data,
      include: {
        buyer: { select: { name: true } },
        seller: sellerSelect,
        listing: { select: { title: true } },
        event: { select: { name: true } },
        payment: true,
      },
    });
    await logAction(req.user.id, "BOOKING_UPDATED", "Booking", id, `status=${row.status}`, tx);
    return row;
  });
  sendSuccess(res, bookingDetail(b), "Booking updated.");
});

const deleteBooking = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Booking not found.");
  await findActive(prisma.booking, id, "Booking not found.");
  const now = softDeleteNow();
  await prisma.$transaction(async (tx) => {
    await tx.commission.updateMany({ where: { bookingId: id, deletedAt: null }, data: { deletedAt: now } });
    await tx.payment.updateMany({ where: { bookingId: id, deletedAt: null }, data: { deletedAt: now } });
    await tx.booking.update({ where: { id }, data: { deletedAt: now } });
    await logAction(req.user.id, "BOOKING_SOFT_DELETED", "Booking", id, "", tx);
  });
  sendSuccess(res, { id }, "Booking removed.");
});

const bulkDeleteBookings = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)];
  const now = softDeleteNow();
  const result = await prisma.$transaction(async (tx) => {
    await tx.commission.updateMany({ where: { bookingId: { in: ids }, deletedAt: null }, data: { deletedAt: now } });
    await tx.payment.updateMany({ where: { bookingId: { in: ids }, deletedAt: null }, data: { deletedAt: now } });
    const r = await tx.booking.updateMany({ where: { id: { in: ids }, deletedAt: null }, data: { deletedAt: now } });
    return r;
  });
  sendSuccess(res, { deleted: result.count }, `${result.count} booking(s) removed.`);
});

// ---------- Payments ----------
const paymentDetail = (p) => ({
  id: p.id,
  bookingId: p.bookingId,
  buyer: p.booking?.buyer?.name,
  seller: p.booking?.seller ? sellerName(p.booking.seller) : null,
  amount: Number(p.amount),
  buyerFee: Number(p.buyerFee),
  method: p.method,
  status: p.status,
  createdAt: p.createdAt.toISOString(),
});

const getPayment = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Payment not found.");
  const p = await prisma.payment.findFirst({
    where: notDeleted({ id }),
    include: { booking: { include: { buyer: { select: { name: true } }, seller: sellerSelect } } },
  });
  if (!p) throw new AppError("Payment not found.", 404);
  sendSuccess(res, paymentDetail(p));
});

const updatePayment = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Payment not found.");
  await findActive(prisma.payment, id, "Payment not found.");
  const { status, method } = req.body;
  const data = {};
  if (status !== undefined) data.status = status;
  if (method !== undefined) data.method = method;

  const p = await prisma.$transaction(async (tx) => {
    const row = await tx.payment.update({
      where: { id },
      data,
      include: { booking: { include: { buyer: { select: { name: true } }, seller: sellerSelect } } },
    });
    await logAction(req.user.id, "PAYMENT_UPDATED", "Payment", id, row.status, tx);
    return row;
  });
  sendSuccess(res, paymentDetail(p), "Payment updated.");
});

const deletePayment = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Payment not found.");
  await findActive(prisma.payment, id, "Payment not found.");
  const now = softDeleteNow();
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id }, data: { deletedAt: now } });
    await logAction(req.user.id, "PAYMENT_SOFT_DELETED", "Payment", id, "", tx);
  });
  sendSuccess(res, { id }, "Payment removed.");
});

const bulkDeletePayments = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)];
  const now = softDeleteNow();
  const result = await prisma.payment.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: now },
  });
  sendSuccess(res, { deleted: result.count }, `${result.count} payment(s) removed.`);
});

// ---------- Commissions ----------
const commissionDetail = (c) => ({
  id: c.id,
  bookingId: c.bookingId,
  seller: c.booking?.seller ? sellerName(c.booking.seller) : null,
  bookingAmount: c.booking ? Number(c.booking.amount) : 0,
  rate: Number(c.rate),
  commission: Number(c.amount),
  sellerNet: Number(c.sellerNet),
  createdAt: c.createdAt.toISOString(),
});

const getCommission = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Commission not found.");
  const c = await prisma.commission.findFirst({
    where: notDeleted({ id }),
    include: { booking: { select: { amount: true, seller: sellerSelect } } },
  });
  if (!c) throw new AppError("Commission not found.", 404);
  sendSuccess(res, commissionDetail(c));
});

const updateCommission = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Commission not found.");
  await findActive(prisma.commission, id, "Commission not found.");
  const { rate, amount, sellerNet } = req.body;
  const data = {};
  if (rate !== undefined) data.rate = rate;
  if (amount !== undefined) data.amount = amount;
  if (sellerNet !== undefined) data.sellerNet = sellerNet;

  const c = await prisma.$transaction(async (tx) => {
    const row = await tx.commission.update({
      where: { id },
      data,
      include: { booking: { select: { amount: true, seller: sellerSelect } } },
    });
    await logAction(req.user.id, "COMMISSION_UPDATED", "Commission", id, "", tx);
    return row;
  });
  sendSuccess(res, commissionDetail(c), "Commission updated.");
});

const deleteCommission = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Commission not found.");
  await findActive(prisma.commission, id, "Commission not found.");
  const now = softDeleteNow();
  await prisma.$transaction(async (tx) => {
    await tx.commission.update({ where: { id }, data: { deletedAt: now } });
    await logAction(req.user.id, "COMMISSION_SOFT_DELETED", "Commission", id, "", tx);
  });
  sendSuccess(res, { id }, "Commission removed.");
});

const bulkDeleteCommissions = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)];
  const now = softDeleteNow();
  const result = await prisma.commission.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: now },
  });
  sendSuccess(res, { deleted: result.count }, `${result.count} commission row(s) removed.`);
});

const eventInclude = { services: true, buyer: { select: { id: true, name: true } } };

const eventAdminDetail = (e) => ({
  ...toEvent(e),
  organizer: e.buyer?.name,
  buyerId: e.buyerId,
  servicesCount: e.services?.length ?? 0,
});

const getEvent = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Event not found.");
  const e = await prisma.event.findFirst({ where: notDeleted({ id }), include: eventInclude });
  if (!e) throw new AppError("Event not found.", 404);
  sendSuccess(res, eventAdminDetail(e));
});

const updateEvent = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Event not found.");
  await findActive(prisma.event, id, "Event not found.");
  const { name, status, location, category, guests, budget, description } = req.body;
  const data = {};
  if (name !== undefined) data.name = name;
  if (status !== undefined) data.status = status;
  if (location !== undefined) data.location = location;
  if (category !== undefined) data.category = category;
  if (guests !== undefined) data.guests = guests;
  if (budget !== undefined) data.budget = budget;
  if (description !== undefined) data.description = description;

  const e = await prisma.$transaction(async (tx) => {
    const row = await tx.event.update({ where: { id }, data, include: eventInclude });
    await logAction(req.user.id, "EVENT_UPDATED", "Event", id, row.name, tx);
    return row;
  });
  sendSuccess(res, eventAdminDetail(e), "Event updated.");
});

const deleteEvent = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Event not found.");
  const existing = await findActive(prisma.event, id, "Event not found.");
  const now = softDeleteNow();
  await prisma.$transaction(async (tx) => {
    await tx.event.update({ where: { id }, data: { deletedAt: now, status: "CANCELLED" } });
    await logAction(req.user.id, "EVENT_SOFT_DELETED", "Event", id, existing.name, tx);
  });
  sendSuccess(res, { id }, "Event removed.");
});

const bulkDeleteEvents = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)];
  const now = softDeleteNow();
  const result = await prisma.event.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: now, status: "CANCELLED" },
  });
  sendSuccess(res, { deleted: result.count }, `${result.count} event(s) removed.`);
});

const reviewDetail = (r) => ({
  id: r.id,
  bookingId: r.bookingId,
  buyer: r.buyer?.name,
  seller: r.seller ? sellerName(r.seller) : null,
  service: r.booking?.listing?.title ?? null,
  rating: r.rating,
  comment: r.comment,
  status: r.status,
  createdAt: r.createdAt.toISOString(),
});

const reviewInclude = {
  buyer: { select: { name: true } },
  seller: sellerSelect,
  booking: { select: { listing: { select: { title: true } } } },
};

const getReview = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Review not found.");
  const r = await prisma.review.findFirst({ where: notDeleted({ id }), include: reviewInclude });
  if (!r) throw new AppError("Review not found.", 404);
  sendSuccess(res, reviewDetail(r));
});

const updateReview = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Review not found.");
  await findActive(prisma.review, id, "Review not found.");
  const { status, comment } = req.body;
  const data = {};
  if (status !== undefined) data.status = status;
  if (comment !== undefined) data.comment = comment;

  const r = await prisma.$transaction(async (tx) => {
    const row = await tx.review.update({ where: { id }, data, include: reviewInclude });
    await logAction(req.user.id, "REVIEW_UPDATED", "Review", id, "", tx);
    return row;
  });
  sendSuccess(res, reviewDetail(r), "Review updated.");
});

const deleteReview = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Review not found.");
  await findActive(prisma.review, id, "Review not found.");
  const now = softDeleteNow();
  await prisma.$transaction(async (tx) => {
    await tx.review.update({ where: { id }, data: { deletedAt: now, status: "REMOVED" } });
    await logAction(req.user.id, "REVIEW_SOFT_DELETED", "Review", id, "", tx);
  });
  sendSuccess(res, { id }, "Review removed.");
});

const bulkDeleteReviews = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)];
  const now = softDeleteNow();
  const result = await prisma.review.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: now, status: "REMOVED" },
  });
  sendSuccess(res, { deleted: result.count }, `${result.count} review(s) removed.`);
});

const disputeDetail = (d) => ({
  id: d.id,
  bookingId: d.bookingId,
  buyer: d.booking?.buyer?.name,
  seller: d.booking?.seller ? sellerName(d.booking.seller) : null,
  raisedBy: d.raisedBy?.name,
  reason: d.description,
  status: d.status,
  resolution: d.resolution,
  createdAt: d.createdAt.toISOString(),
});

const disputeInclude = {
  raisedBy: { select: { name: true } },
  booking: { include: { buyer: { select: { name: true } }, seller: sellerSelect } },
};

const getDispute = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Dispute not found.");
  const d = await prisma.dispute.findFirst({ where: notDeleted({ id }), include: disputeInclude });
  if (!d) throw new AppError("Dispute not found.", 404);
  sendSuccess(res, disputeDetail(d));
});

const deleteDispute = asyncHandler(async (req, res) => {
  const id = parseId(req.params.id, "Dispute not found.");
  await findActive(prisma.dispute, id, "Dispute not found.");
  const now = softDeleteNow();
  await prisma.$transaction(async (tx) => {
    await tx.dispute.update({ where: { id }, data: { deletedAt: now } });
    await logAction(req.user.id, "DISPUTE_SOFT_DELETED", "Dispute", id, "", tx);
  });
  sendSuccess(res, { id }, "Dispute removed.");
});

const bulkDeleteDisputes = asyncHandler(async (req, res) => {
  const ids = [...new Set(req.body.ids)];
  const now = softDeleteNow();
  const result = await prisma.dispute.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: now },
  });
  sendSuccess(res, { deleted: result.count }, `${result.count} dispute(s) removed.`);
});

module.exports = {
  getUser,
  updateUser,
  deleteUser,
  bulkDeleteUsers,
  getListing,
  updateListing,
  deleteListing,
  bulkDeleteListings,
  getBooking,
  updateBooking,
  deleteBooking,
  bulkDeleteBookings,
  getPayment,
  updatePayment,
  deletePayment,
  bulkDeletePayments,
  getCommission,
  updateCommission,
  deleteCommission,
  bulkDeleteCommissions,
  getEvent,
  updateEvent,
  deleteEvent,
  bulkDeleteEvents,
  getReview,
  updateReview,
  deleteReview,
  bulkDeleteReviews,
  getDispute,
  deleteDispute,
  bulkDeleteDisputes,
};