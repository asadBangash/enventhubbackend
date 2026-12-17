const prisma = require("../config/db");
const AppError = require("./AppError");
const { bookingInclude } = require("./includes");

const STUCK_MS = 12 * 60 * 1000;

const releaseStuckPayment = async (bookingId) => {
  const payment = await prisma.payment.findUnique({ where: { bookingId } });
  if (!payment || payment.status !== "PROCESSING") return false;
  const age = Date.now() - payment.createdAt.getTime();
  if (age < STUCK_MS) return false;
  await prisma.payment.update({
    where: { bookingId },
    data: { status: "FAILED" },
  });
  return true;
};

const abandonInProgressPayment = async (bookingId, buyerId) => {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { payment: true },
  });
  if (!booking || booking.buyerId !== buyerId) throw new AppError("Booking not found.", 404);
  if (booking.payment?.status !== "PROCESSING") return false;
  await prisma.payment.update({ where: { bookingId }, data: { status: "FAILED" } });
  return true;
};

const assertPayableBooking = async (bookingId, buyerId) => {
  await releaseStuckPayment(bookingId);

  let booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: bookingInclude,
  });
  if (!booking || booking.buyerId !== buyerId) throw new AppError("Booking not found.", 404);
  if (!["CONFIRMED", "IN_PROGRESS"].includes(booking.status)) {
    throw new AppError("Payment is available after the provider accepts your booking.", 409);
  }
  if (booking.payment?.status === "PAID") throw new AppError("This booking is already paid.", 409);
  if (booking.payment?.status === "PROCESSING") {
    throw new AppError(
      "A payment is already in progress for this booking. Cancel it below and try again, or wait a few minutes.",
      409,
    );
  }
  return booking;
};

assertPayableBooking.releaseStuckPayment = releaseStuckPayment;
assertPayableBooking.abandonInProgressPayment = abandonInProgressPayment;

module.exports = assertPayableBooking;