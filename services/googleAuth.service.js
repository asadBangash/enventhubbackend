const { OAuth2Client } = require("google-auth-library");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const prisma = require("../config/db");
const { getGoogleClientId, isGoogleEnabled } = require("./oauthSettings.service");
const AppError = require("../utils/AppError");

const verifyGoogleCredential = async (credential) => {
  if (!(await isGoogleEnabled())) throw new AppError("Google sign-in is not configured on the server.", 503);
  const clientId = await getGoogleClientId();
  const client = new OAuth2Client(clientId);
  const ticket = await client.verifyIdToken({
    idToken: credential,
    audience: clientId,
  });
  const payload = ticket.getPayload();
  if (!payload?.email) throw new AppError("Google account has no email.", 400);
  return {
    googleId: payload.sub,
    email: payload.email.toLowerCase(),
    name: payload.name || payload.email.split("@")[0],
    avatarUrl: payload.picture || null,
    emailVerified: payload.email_verified,
  };
};

const findOrCreateUser = async (profile, role = "buyer") => {
  let user =
    (await prisma.user.findFirst({
      where: { deletedAt: null, OR: [{ googleId: profile.googleId }, { email: profile.email }] },
      include: { sellerProfile: true },
    })) || null;

  if (user) {
    if (!user.googleId) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { googleId: profile.googleId, avatarUrl: user.avatarUrl || profile.avatarUrl },
        include: { sellerProfile: true },
      });
    }
    if (user.status !== "active") throw new AppError("This account is suspended.", 403);
    return user;
  }

  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 12);
  user = await prisma.user.create({
    data: {
      name: profile.name,
      email: profile.email,
      googleId: profile.googleId,
      passwordHash,
      role,
      avatarUrl: profile.avatarUrl,
      ...(role === "seller" && {
        sellerProfile: {
          create: {
            businessName: profile.name,
            verificationStatus: "submitted",
            isVerified: false,
          },
        },
      }),
    },
    include: { sellerProfile: true },
  });
  return user;
};

module.exports = { isEnabled: isGoogleEnabled, verifyGoogleCredential, findOrCreateUser };