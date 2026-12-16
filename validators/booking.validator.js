const { z } = require("zod");

const createBookingSchema = z.object({
  listingId: z.coerce.number().int().positive(),
  eventId: z.coerce.number().int().positive().optional(),
  eventDate: z.string().min(8),
  eventTime: z.string().trim().max(32).optional(),
  location: z.string().trim().max(255).optional(),
  requirements: z.string().trim().max(5000).optional(),
  packageTier: z.enum(["BASIC", "STANDARD", "PREMIUM"]).optional(),
  amount: z.coerce.number().positive().optional(),
});

// Seller confirms (CONFIRMED); buyer pays while CONFIRMED/IN_PROGRESS; payout after buyer confirms completion.
const updateBookingStatusSchema = z.object({
  status: z.enum(["CONFIRMED", "CANCELLED", "IN_PROGRESS", "COMPLETED"], {
    message: "Invalid booking status.",
  }),
  note: z.string().trim().max(1000).optional(),
});

const checkoutPaymentSchema = z.object({
  bookingId: z.coerce.number().int().positive("Booking is required."),
});

const confirmSessionSchema = z.object({
  bookingId: z.coerce.number().int().positive("Booking is required."),
  sessionId: z.string().min(8, "Invalid session."),
});

const createPaymentSchema = z.object({
  bookingId: z.coerce.number().int().positive("Booking is required."),
  idempotencyKey: z.string().min(8, "Invalid payment key.").max(100),
  method: z.enum(["card", "jazzcash", "easypaisa", "bank_transfer", "bank"]).optional(),
});

module.exports = {
  createBookingSchema,
  updateBookingStatusSchema,
  createPaymentSchema,
  checkoutPaymentSchema,
  confirmSessionSchema,
};