/**
 * Store Google OAuth Web client ID in platform settings (same as Admin → Settings → Sign-in).
 * Usage: node scripts/set-google-oauth.js YOUR_CLIENT_ID.apps.googleusercontent.com
 */
require("dotenv").config();
const prisma = require("../config/db");
const { saveOAuthSettings } = require("../services/oauthSettings.service");

const id = process.argv[2]?.trim();
if (!id || !id.includes(".apps.googleusercontent.com")) {
  console.error("Usage: node scripts/set-google-oauth.js <google-client-id>");
  process.exit(1);
}

(async () => {
  const admin = await prisma.user.findFirst({ where: { role: "admin", deletedAt: null } });
  if (!admin) throw new Error("No admin user found.");
  await saveOAuthSettings({ googleClientId: id }, admin.id);
  console.log("Google client ID saved.");
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});