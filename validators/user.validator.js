const { z } = require("zod");

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  avatarUrl: z.string().trim().max(500).nullable().optional(),
  organizationName: z.string().trim().max(200).nullable().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(8),
  newPassword: z.string().min(8).max(128),
});

const googleAuthSchema = z.object({
  credential: z.string().min(20, "Missing Google credential."),
  role: z.enum(["buyer", "seller"]).optional(),
});

module.exports = { updateProfileSchema, changePasswordSchema, googleAuthSchema };