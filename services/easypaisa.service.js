const crypto = require("crypto");
const { getEffectiveEasypaisa } = require("./paymentSettings.service");

const checkoutUrl = (cfg) =>
  cfg.sandbox
    ? "https://easypaystg.easypaisa.com.pk/easypay/Index.jsf"
    : "https://easypay.easypaisa.com.pk/easypay/Index.jsf";

const formatExpiry = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
};

const aesKey = (hashKey) => {
  const raw = Buffer.from(hashKey, "utf8");
  if (raw.length === 16 || raw.length === 24 || raw.length === 32) return raw;
  const key = Buffer.alloc(16);
  raw.copy(key, 0, 0, Math.min(raw.length, 16));
  return key;
};

const buildMerchantHashedReq = (params, hashKey) => {
  const keys = Object.keys(params)
    .filter((k) => k !== "merchantHashedReq" && params[k] !== undefined && params[k] !== "")
    .sort();
  const payload = keys.map((k) => `${k}=${params[k]}`).join("&");
  const key = aesKey(hashKey);
  const cipher = crypto.createCipheriv(`aes-${key.length * 8}-ecb`, key, null);
  return Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]).toString("base64");
};

const isEnabled = async () => Boolean(await getEffectiveEasypaisa());

const createHostedCheckout = async ({ booking, buyer }) => {
  const cfg = await getEffectiveEasypaisa();
  if (!cfg) throw new Error("EasyPaisa is not configured.");

  const { backendUrl } = require("../config/env");
  const postBackURL = `${backendUrl}/api/payments/easypaisa/callback`;
  const orderRefNum = `EH${booking.id}T${Date.now()}`.slice(0, 30);
  const amount = Number(booking.amount).toFixed(1);

  const fields = {
    amount,
    autoRedirect: "1",
    emailAddr: buyer.email || "customer@eventhub.pk",
    mobileNum: (buyer.phone || cfg.defaultMobile || "03000000000").replace(/^\+92/, "0"),
    orderRefNum,
    paymentMethod: cfg.paymentMethod || "MA_PAYMENT",
    postBackURL,
    storeId: cfg.storeId,
    expiryDate: formatExpiry(new Date(Date.now() + 60 * 60 * 1000)),
  };

  fields.merchantHashedReq = buildMerchantHashedReq(fields, cfg.hashKey);

  return {
    action: checkoutUrl(cfg),
    method: "POST",
    fields,
    orderRefNum,
    bookingId: booking.id,
  };
};

const isSuccessResponse = (body) => {
  const status = String(body.status || body.Status || body.responseCode || "").toLowerCase();
  if (status === "success" || status === "000" || status === "paid") return true;
  return String(body.desc || body.responseDesc || "").toLowerCase().includes("success");
};

const parseCallback = (body) => {
  let bookingId = Number(body.orderRefNum?.match(/^EH(\d+)/)?.[1]);
  if (!bookingId && body.orderRefNum) {
    bookingId = Number(String(body.orderRefNum).replace(/\D/g, "").slice(0, 8));
  }
  return { bookingId, orderRefNum: body.orderRefNum, fields: body };
};

module.exports = {
  isEnabled,
  createHostedCheckout,
  isSuccessResponse,
  parseCallback,
  getEffectiveEasypaisa,
};