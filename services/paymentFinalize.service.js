const prisma = require("../config/db");
const { bookingInclude } = require("../utils/includes");
const { notify } = require("./notification.service");
const { writeLedger } = require("./ledger.service");
const { ensureCommissionForBooking } = require("./commission.service");

/**
 * Record a successful gateway payment (JazzCash / EasyPaisa / demo).
 * Funds are marked HELD until buyer confirms event completion (platform settlement).
 */
const finalizeGatewayPayment = async ({
  bookingId,
  method,
  idempotencyKey,
  gatewayTxnRef,
  meta = {},
}) => {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { payment: true },
  });
  if (!booking) return { ok: false, reason: "booking_not_found" };
  if (booking.payment?.status === "PAID") return { ok: true, alreadyPaid: true };

  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.payment.findUnique({ where: { bookingId } });
      if (existing?.status === "PAID") return;

      if (existing && existing.status === "PROCESSING") {
        await tx.payment.update({
          where: { bookingId },
          data: {
            method,
            status: "PAID",
            escrowState: "HELD",
            idempotencyKey,
            gatewayTxnRef: gatewayTxnRef || existing.gatewayTxnRef,
          },
        });
      } else {
        await tx.payment.create({
          data: {
            bookingId,
            method,
            amount: booking.amount,
            buyerFee: 0,
            status: "PAID",
            escrowState: "HELD",
            idempotencyKey,
            gatewayTxnRef: gatewayTxnRef || null,
          },
        });
      }

      await writeLedger(tx, {
        bookingId,
        userId: booking.buyerId,
        entryType: "CUSTOMER_PAYMENT_HELD",
        direction: "DEBIT",
        amount: Number(booking.amount),
        reference: idempotencyKey,
        meta: { escrow: true, gateway: method, ...meta },
      });

      await notify(
        booking.sellerId,
        "payment",
        `Customer paid for booking #${bookingId} via ${method} (held until completion).`,
        tx
      );
      await notify(
        booking.buyerId,
        "payment",
        `Your payment for booking #${bookingId} is secured until you confirm event completion.`,
        tx
      );

      await ensureCommissionForBooking(booking, tx);
    });
  } catch (err) {
    if (err.code === "P2002") return { ok: true, alreadyPaid: true };
    throw err;
  }

  return { ok: true };
};

const markGatewayProcessing = async (bookingId, method, gatewayTxnRef, idempotencyKey) => {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { payment: true },
  });
  if (!booking) throw new Error("booking_not_found");
  if (booking.payment?.status === "PAID") throw new Error("already_paid");

  await prisma.$transaction(async (tx) => {
    const existing = await tx.payment.findUnique({ where: { bookingId } });
    if (existing?.status === "PAID") return;
    if (existing) {
      await tx.payment.update({
        where: { bookingId },
        data: {
          method,
          status: "PROCESSING",
          escrowState: "NONE",
          idempotencyKey,
          gatewayTxnRef,
        },
      });
    } else {
      await tx.payment.create({
        data: {
          bookingId,
          method,
          amount: booking.amount,
          buyerFee: 0,
          status: "PROCESSING",
          escrowState: "NONE",
          idempotencyKey,
          gatewayTxnRef,
        },
      });
    }
  });

  return prisma.booking.findUnique({ where: { id: bookingId }, include: bookingInclude });
};

module.exports = { finalizeGatewayPayment, markGatewayProcessing };