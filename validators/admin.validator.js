const { z } = require("zod");

const setUserStatusSchema = z.object({
  status: z.enum(["active", "suspended"], { message: "Status must be active or suspended." }),
});

const verificationDecisionSchema = z
  .object({
    decision: z.enum(["approved", "rejected"], { message: "Decision must be approved or rejected." }),
    reviewNote: z.string().trim().max(1000).optional(),
  })
  .refine((d) => d.decision === "approved" || (d.reviewNote && d.reviewNote.length >= 3), {
    message: "Please explain why the request was rejected.",
    path: ["reviewNote"],
  });

const createCategorySchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(60),
  type: z.enum(["service", "event"], { message: "Type must be service or event." }),
});

const updateCategorySchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(60),
});

const moderateReviewSchema = z.object({
  status: z.enum(["PUBLISHED", "REMOVED"], { message: "Status must be PUBLISHED or REMOVED." }),
});

const resolveDisputeSchema = z.object({
  status: z.enum(["RESOLVED", "REJECTED"], { message: "Status must be RESOLVED or REJECTED." }),
  resolution: z.string().trim().min(5, "Please explain the decision.").max(2000),
});

const bulkDeleteSchema = z.object({
  ids: z.array(z.coerce.number().int().positive()).min(1).max(200),
});

const adminUpdateUserSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z.string().email().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    city: z.string().trim().max(80).nullable().optional(),
    status: z.enum(["active", "suspended"]).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "No fields to update." });

const adminUpdateListingSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    description: z.string().max(8000).optional(),
    price: z.coerce.number().nonnegative().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    status: z.enum(["DRAFT", "PENDING", "APPROVED", "REJECTED", "ARCHIVED"]).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "No fields to update." });

const adminUpdateBookingSchema = z
  .object({
    status: z.enum(["PENDING", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]).optional(),
    amount: z.coerce.number().positive().optional(),
    note: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "No fields to update." });

const adminUpdatePaymentSchema = z
  .object({
    status: z.enum(["PENDING", "PAID", "FAILED", "REFUNDED"]).optional(),
    method: z.string().trim().min(1).max(40).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "No fields to update." });

const adminUpdateEventSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    status: z.enum(["DRAFT", "UPCOMING", "CANCELLED"]).optional(),
    category: z.string().trim().max(80).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    guests: z.coerce.number().int().positive().nullable().optional(),
    budget: z.coerce.number().nonnegative().nullable().optional(),
    description: z.string().max(5000).nullable().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "No fields to update." });

const adminUpdateReviewSchema = z
  .object({
    status: z.enum(["PUBLISHED", "REMOVED"]).optional(),
    comment: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "No fields to update." });

const adminUpdateOauthSchema = z.object({
  googleClientId: z
    .string()
    .trim()
    .min(10, "Client ID is required.")
    .refine((v) => v.includes(".apps.googleusercontent.com"), "Use a valid Google OAuth Web client ID."),
});

const adminUpdateCommissionSchema = z
  .object({
    rate: z.coerce.number().min(0).max(1).optional(),
    amount: z.coerce.number().nonnegative().optional(),
    sellerNet: z.coerce.number().nonnegative().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, { message: "No fields to update." });

module.exports = {
  setUserStatusSchema,
  verificationDecisionSchema,
  createCategorySchema,
  updateCategorySchema,
  moderateReviewSchema,
  resolveDisputeSchema,
  bulkDeleteSchema,
  adminUpdateUserSchema,
  adminUpdateListingSchema,
  adminUpdateBookingSchema,
  adminUpdatePaymentSchema,
  adminUpdateCommissionSchema,
  adminUpdateOauthSchema,
  adminUpdateEventSchema,
  adminUpdateReviewSchema,
};