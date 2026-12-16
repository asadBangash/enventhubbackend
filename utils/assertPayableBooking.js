const prisma = require("../config/db");
const AppError = require("./AppError");
const { bookingInclude } = require("./includes");

const assertPayableBooking = async (bookingId, buyerId) => {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: bookingInclude,
  });
  if (!booking || booking.buyerId !== buyerId) throw new AppError("Booking not found.", 404);
  if (!["CONFIRMED", "IN_PROGRESS"].includes(booking.status)) {
    throw new AppError("Payment is available after the provider accepts your booking.", 409);
  }
  if (booking.payment?.status === "PAID") throw new AppError("This booking is already paid.", 409);
  if (booking.payment?.status === "PROCESSING") {
    throw new AppError("A payment is already in progress for this booking. Complete or wait for it to expire.", 409);
  }
  return booking;
};

module.exports = assertPayableBooking;