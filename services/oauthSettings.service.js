const prisma = require("../config/db");
const env = require("../config/env");

const OAUTH_SETTINGS_KEY = "oauth_settings";

let cache = { at: 0, googleClientId: null };

async function getGoogleClientId() {
  if (cache.googleClientId && Date.now() - cache.at < 15000) return cache.googleClientId;
  if (env.google.clientId) {
    cache = { at: Date.now(), googleClientId: env.google.clientId };
    return env.google.clientId;
  }
  const row = await prisma.platformSetting.findUnique({ where: { key: OAUTH_SETTINGS_KEY } });
  let fromDb = "";
  if (row?.value) {
    try {
      fromDb = JSON.parse(row.value).googleClientId || "";
    } catch {
      fromDb = "";
    }
  }
  cache = { at: Date.now(), googleClientId: fromDb };
  return fromDb;
}

async function isGoogleEnabled() {
  return Boolean(await getGoogleClientId());
}

async function getPublicOAuthSettings() {
  const googleClientId = await getGoogleClientId();
  return {
    googleClientId: googleClientId || "",
    googleFromEnv: Boolean(env.google.clientId),
  };
}

async function saveOAuthSettings(patch, adminId) {
  const current = await getPublicOAuthSettings();
  const googleClientId =
    patch.googleClientId !== undefined ? String(patch.googleClientId || "").trim() : current.googleClientId;
  const value = JSON.stringify({ googleClientId });
  await prisma.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: OAUTH_SETTINGS_KEY },
      create: { key: OAUTH_SETTINGS_KEY, value },
      update: { value },
    });
    await tx.auditLog.create({
      data: {
        adminId,
        action: "OAUTH_SETTINGS_UPDATE",
        entity: "platform",
        details: JSON.stringify({ googleConfigured: Boolean(googleClientId) }),
      },
    });
  });
  cache = { at: 0, googleClientId: null };
  return getPublicOAuthSettings();
}

module.exports = {
  getGoogleClientId,
  isGoogleEnabled,
  getPublicOAuthSettings,
  saveOAuthSettings,
  OAUTH_SETTINGS_KEY,
};