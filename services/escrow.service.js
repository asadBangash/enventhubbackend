const prisma = require("../config/db");
const { getStripeClient, isEnabled } = require("./stripe.service");
const { calculateCommission } = require("./commission.service");
const { writeLedger } = require("./ledger.service");
const { notify } = require("./notification.service");
const { transferSellerNet } = require("./stripeConnect.service");

const openDispute = async (tx, bookingId) =>
  tx.dispute.count({ where: { bookingId, status: "OPEN" } });

const captureEscrowForBooking = async (bookingId) => {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { payment: true, commission: true, payoutRequest: true, disputes: true },
  });
  if (!booking?.payment || booking.payment.status !== "PAID") {
    return { ok: false, reason: "not_paid" };
  }
  if (booking.payment.escrowState === "RELEASED") {
    return { ok: true, alreadyReleased: true };
  }
  if (await openDispute(prisma, bookingId)) {
    return { ok: false, reason: "dispute_open" };
  }

  const intentId = booking.payment.stripePaymentIntentId;
  const stripe = await getStripeClient();
  if (stripe && (await isEnabled()) && intentId && booking.payment.escrowState === "HELD") {
    try {
      const intent = await stripe.paymentIntents.retrieve(intentId);
      if (intent.status === "requires_capture") {
        await stripe.paymentIntents.capture(intentId);
      } else if (!["succeeded", "processing"].includes(intent.status)) {
        console.warn(`Stripe PI ${intentId} status=${intent.status}; continuing escrow release.`);
      }
    } catch (err) {
      console.error("Stripe capture failed:", err.message);
      // Do not block commission / payout ledger when capture already happened or card was authorized in test mode.
    }
  }

  let pendingPayoutId = null;
  let sellerNetAmount = 0;

  await prisma.$transaction(async (tx) => {
    if (await openDispute(tx, bookingId)) {
      throw new Error("DISPUTE_OPEN");
    }

    await tx.payment.update({
      where: { bookingId },
      data: { escrowState: "RELEASED", capturedAt: new Date() },
    });

    let commission = booking.commission;
    if (!commission) {
      const calc = await calculateCommission(booking, tx);
      commission = await tx.commission.create({
        data: {
          bookingId,
          rate: calc.rate,
          amount: calc.amount,
          sellerNet: calc.sellerNet,
        },
      });
      await writeLedger(tx, {
        bookingId,
        userId: null,
        entryType: "PLATFORM_COMMISSION",
        direction: "CREDIT",
        amount: calc.amount,
        reference: `booking-${bookingId}`,
        meta: { rate: calc.rate },
      });
      await writeLedger(tx, {
        bookingId,
        userId: booking.sellerId,
        entryType: "SELLER_EARNINGS",
        direction: "CREDIT",
        amount: calc.sellerNet,
        reference: `booking-${bookingId}`,
      });
    }

    sellerNetAmount = Number(commission.sellerNet);
    const existingPayout = await tx.payoutRequest.findFirst({ where: { bookingId } });
    if (!existingPayout) {
      const onHold = (await openDispute(tx, bookingId)) > 0;
      const created = await tx.payoutRequest.create({
        data: {
          sellerId: booking.sellerId,
          bookingId,
          amount: commission.sellerNet,
          status: onHold ? "ON_HOLD" : "PENDING",
          note: `Auto payout for booking #${bookingId}`,
        },
      });
      if (created.status === "PENDING") pendingPayoutId = created.id;
    } else if (existingPayout.status === "PENDING") {
      pendingPayoutId = existingPayout.id;
    }

    await notify(booking.sellerId, "payout", `Earnings for booking #${bookingId} are ready for payout.`, tx);
    await notify(booking.buyerId, "booking", `Payment for booking #${bookingId} was released to the provider.`, tx);
  });

  if (pendingPayoutId) {
    const freshBooking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { payment: true },
    });
    try {
      const transfer = await transferSellerNet(freshBooking, sellerNetAmount);
      if (transfer.ok) {
        await prisma.payoutRequest.update({
          where: { id: pendingPayoutId },
          data: {
            status: "PAID",
            note: `Stripe Connect transfer ${transfer.transferId}`,
            processedAt: new Date(),
          },
        });
      }
    } catch (err) {
      console.error("Stripe Connect transfer failed:", err.message);
      await prisma.payoutRequest.update({
        where: { id: pendingPayoutId },
        data: { status: "FAILED", note: `Transfer failed: ${err.message}`.slice(0, 500) },
      });
    }
  }

  return { ok: true };
};

module.exports = { captureEscrowForBooking };