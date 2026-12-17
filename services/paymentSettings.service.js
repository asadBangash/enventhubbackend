const prisma = require("../config/db");
const env = require("../config/env");

const PAYMENT_SETTINGS_KEY = "payment_gateway_settings";

const PLACEHOLDER_KEY = (value) =>
  typeof value === "string" &&
  (value.includes("placeholder") || value.includes("replace_me") || value === "sk_test_" || value === "pk_test_");

const JAZZCASH_PLACEHOLDER = (cfg) =>
  !cfg?.merchantId ||
  cfg.merchantId === "MC00000" ||
  cfg.password === "sandbox_pp_password" ||
  cfg.integritySalt === "sandbox_integrity_salt";

const EASYPAISA_PLACEHOLDER = (cfg) =>
  !cfg?.storeId || cfg.storeId === "00000" || cfg.hashKey === "0123456789ABCDEF";

const DEFAULT_SETTINGS = {
  demoEnabled: true,
  stripe: {
    enabled: true,
    publishableKey: "",
    secretKey: "",
    webhookSecret: "",
    currency: "usd",
    connectEnabled: false,
  },
  jazzcash: {
    enabled: false,
    sandbox: true,
    merchantId: "MC00000",
    password: "sandbox_pp_password",
    integritySalt: "sandbox_integrity_salt",
    bankId: "",
    productId: "",
    defaultMobile: "03001234567",
  },
  easypaisa: {
    enabled: false,
    sandbox: true,
    storeId: "00000",
    hashKey: "0123456789ABCDEF",
    paymentMethod: "MA_PAYMENT",
    defaultMobile: "03001234567",
  },
};

let cache = { at: 0, data: null };

const deepMerge = (base, patch) => {
  const out = { ...base };
  for (const key of Object.keys(patch || {})) {
    if (patch[key] && typeof patch[key] === "object" && !Array.isArray(patch[key])) {
      out[key] = { ...base[key], ...patch[key] };
    } else if (patch[key] !== undefined) {
      out[key] = patch[key];
    }
  }
  return out;
};

const envFallbackStripe = () => ({
  enabled: Boolean(env.stripe.secretKey),
  publishableKey: env.stripe.publishableKey || "",
  secretKey: env.stripe.secretKey || "",
  webhookSecret: env.stripe.webhookSecret || "",
  currency: env.stripe.currency || "usd",
  connectEnabled: env.stripe.connectEnabled,
});

const envFallbackJazzcash = () => ({
  enabled: Boolean(env.jazzcash.merchantId && env.jazzcash.password && env.jazzcash.integritySalt),
  sandbox: env.jazzcash.sandbox,
  merchantId: env.jazzcash.merchantId || "",
  password: env.jazzcash.password || "",
  integritySalt: env.jazzcash.integritySalt || "",
  bankId: env.jazzcash.bankId || "",
  productId: env.jazzcash.productId || "",
  defaultMobile: env.jazzcash.defaultMobile || "",
});

const envFallbackEasypaisa = () => ({
  enabled: Boolean(env.easypaisa.storeId && env.easypaisa.hashKey),
  sandbox: env.easypaisa.sandbox,
  storeId: env.easypaisa.storeId || "",
  hashKey: env.easypaisa.hashKey || "",
  paymentMethod: env.easypaisa.paymentMethod || "MA_PAYMENT",
  defaultMobile: env.easypaisa.defaultMobile || "",
});

async function getSettings() {
  if (cache.data && Date.now() - cache.at < 15000) return cache.data;

  const row = await prisma.platformSetting.findUnique({ where: { key: PAYMENT_SETTINGS_KEY } });
  let fromDb = {};
  if (row?.value) {
    try {
      fromDb = JSON.parse(row.value);
    } catch {
      fromDb = {};
    }
  }

  const merged = deepMerge(DEFAULT_SETTINGS, fromDb);
  cache = { at: Date.now(), data: merged };
  return merged;
}

function invalidateCache() {
  cache = { at: 0, data: null };
}

const credentialPresent = (gateway) => {
  if (gateway === "stripe") {
    const s = envFallbackStripe();
    return Boolean(s.secretKey && s.publishableKey);
  }
  if (gateway === "jazzcash") {
    const j = envFallbackJazzcash();
    return Boolean(j.merchantId && j.password && j.integritySalt);
  }
  if (gateway === "easypaisa") {
    const e = envFallbackEasypaisa();
    return Boolean(e.storeId && e.hashKey);
  }
  return false;
};

async function getEffectiveStripe() {
  const s = await getSettings();
  const db = s.stripe;
  const fromEnv = envFallbackStripe();
  let publishableKey = db.publishableKey || fromEnv.publishableKey;
  let secretKey = db.secretKey || fromEnv.secretKey;
  if (PLACEHOLDER_KEY(secretKey)) secretKey = fromEnv.secretKey && !PLACEHOLDER_KEY(fromEnv.secretKey) ? fromEnv.secretKey : "";
  if (PLACEHOLDER_KEY(publishableKey)) {
    publishableKey =
      fromEnv.publishableKey && !PLACEHOLDER_KEY(fromEnv.publishableKey) ? fromEnv.publishableKey : "";
  }
  const hasKeys = Boolean(publishableKey && secretKey && !PLACEHOLDER_KEY(secretKey));
  const toggledOn = db.enabled || fromEnv.enabled || (s.demoEnabled && hasKeys);
  if (!toggledOn || !hasKeys) return null;
  return {
    enabled: true,
    publishableKey,
    secretKey,
    webhookSecret: db.webhookSecret || fromEnv.webhookSecret,
    currency: (db.currency || fromEnv.currency || "usd").toLowerCase(),
    connectEnabled: Boolean(db.connectEnabled || fromEnv.connectEnabled),
  };
}

async function getEffectiveJazzcash() {
  const s = await getSettings();
  const db = s.jazzcash;
  const fromEnv = envFallbackJazzcash();
  if (db.enabled === false) return null;
  const enabled = db.enabled || fromEnv.enabled;
  if (!enabled) return null;
  const cfg = {
    sandbox: db.sandbox !== undefined ? db.sandbox : fromEnv.sandbox,
    merchantId: db.merchantId || fromEnv.merchantId,
    password: db.password || fromEnv.password,
    integritySalt: db.integritySalt || fromEnv.integritySalt,
    bankId: db.bankId || fromEnv.bankId,
    productId: db.productId || fromEnv.productId,
    defaultMobile: db.defaultMobile || fromEnv.defaultMobile,
  };
  if (!cfg.merchantId || !cfg.password || !cfg.integritySalt) return null;
  if (JAZZCASH_PLACEHOLDER(cfg)) return null;
  return cfg;
}

async function getEffectiveEasypaisa() {
  const s = await getSettings();
  const db = s.easypaisa;
  const fromEnv = envFallbackEasypaisa();
  if (db.enabled === false) return null;
  const enabled = db.enabled || fromEnv.enabled;
  if (!enabled) return null;
  const cfg = {
    sandbox: db.sandbox !== undefined ? db.sandbox : fromEnv.sandbox,
    storeId: db.storeId || fromEnv.storeId,
    hashKey: db.hashKey || fromEnv.hashKey,
    paymentMethod: db.paymentMethod || fromEnv.paymentMethod,
    defaultMobile: db.defaultMobile || fromEnv.defaultMobile,
  };
  if (!cfg.storeId || !cfg.hashKey) return null;
  if (EASYPAISA_PLACEHOLDER(cfg)) return null;
  return cfg;
}

async function isDemoEnabled() {
  const s = await getSettings();
  return Boolean(s.demoEnabled);
}

const mask = (value) => {
  if (!value) return "";
  if (value.length <= 4) return "****";
  return `${"*".repeat(Math.min(8, value.length - 4))}${value.slice(-4)}`;
};

async function getPublicAdminSettings() {
  const s = await getSettings();
  const [stripe, jazzcashCfg, easypaisaCfg] = await Promise.all([
    getEffectiveStripe(),
    getEffectiveJazzcash(),
    getEffectiveEasypaisa(),
  ]);
  const stripeKeysInDb = Boolean(
    s.stripe.publishableKey &&
      s.stripe.secretKey &&
      !PLACEHOLDER_KEY(s.stripe.secretKey) &&
      !String(s.stripe.secretKey).includes("*"),
  );
  return {
    demoEnabled: s.demoEnabled,
    stripeEnabled: Boolean(stripe),
    jazzcashEnabled: Boolean(jazzcashCfg),
    easypaisaEnabled: Boolean(easypaisaCfg),
    stripeConnectEnabled: Boolean(stripe?.connectEnabled),
    stripeKeysMissing: Boolean(s.demoEnabled || s.stripe.enabled) && !stripe,
    stripeKeysInDb,
    jazzcashToggle: Boolean(s.jazzcash.enabled),
    easypaisaToggle: Boolean(s.easypaisa.enabled),
    jazzcashNeedsCredentials: Boolean(s.jazzcash.enabled) && !jazzcashCfg,
    easypaisaNeedsCredentials: Boolean(s.easypaisa.enabled) && !easypaisaCfg,
    settings: {
      demoEnabled: s.demoEnabled,
      stripe: {
        enabled: s.stripe.enabled,
        publishableKey: s.stripe.publishableKey,
        secretKey: mask(s.stripe.secretKey),
        webhookSecret: mask(s.stripe.webhookSecret),
        currency: s.stripe.currency,
        connectEnabled: s.stripe.connectEnabled,
        configured: Boolean(s.stripe.secretKey),
      },
      jazzcash: {
        enabled: s.jazzcash.enabled,
        sandbox: s.jazzcash.sandbox,
        merchantId: s.jazzcash.merchantId,
        password: mask(s.jazzcash.password),
        integritySalt: mask(s.jazzcash.integritySalt),
        bankId: s.jazzcash.bankId,
        productId: s.jazzcash.productId,
        defaultMobile: s.jazzcash.defaultMobile,
        configured: Boolean(s.jazzcash.merchantId && s.jazzcash.password),
      },
      easypaisa: {
        enabled: s.easypaisa.enabled,
        sandbox: s.easypaisa.sandbox,
        storeId: s.easypaisa.storeId,
        hashKey: mask(s.easypaisa.hashKey),
        paymentMethod: s.easypaisa.paymentMethod,
        defaultMobile: s.easypaisa.defaultMobile,
        configured: Boolean(s.easypaisa.storeId && s.easypaisa.hashKey),
      },
    },
  };
}

const SECRET_PATHS = [
  ["stripe", "secretKey"],
  ["stripe", "webhookSecret"],
  ["jazzcash", "password"],
  ["jazzcash", "integritySalt"],
  ["easypaisa", "hashKey"],
];

async function saveSettings(patch, adminId) {
  const current = await getSettings();
  const next = deepMerge(current, patch);

  if (next.demoEnabled && next.stripe.publishableKey && next.stripe.secretKey && !PLACEHOLDER_KEY(next.stripe.secretKey)) {
    next.stripe.enabled = true;
  }

  SECRET_PATHS.forEach(([group, field]) => {
    const val = patch?.[group]?.[field];
    if (val === undefined || val === null || val === "" || String(val).includes("*")) {
      next[group][field] = current[group][field];
    }
  });

  await prisma.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: PAYMENT_SETTINGS_KEY },
      create: { key: PAYMENT_SETTINGS_KEY, value: JSON.stringify(next) },
      update: { value: JSON.stringify(next) },
    });
    await tx.auditLog.create({
      data: {
        adminId,
        action: "PAYMENT_SETTINGS_UPDATE",
        entity: "platform",
        details: JSON.stringify({
          demoEnabled: next.demoEnabled,
          stripeEnabled: next.stripe.enabled,
          jazzcashEnabled: next.jazzcash.enabled,
          easypaisaEnabled: next.easypaisa.enabled,
        }),
      },
    });
  });

  invalidateCache();
  return next;
}

module.exports = {
  getSettings,
  getEffectiveStripe,
  getEffectiveJazzcash,
  getEffectiveEasypaisa,
  isDemoEnabled,
  getPublicAdminSettings,
  saveSettings,
  invalidateCache,
  PAYMENT_SETTINGS_KEY,
  DEFAULT_SETTINGS,
};