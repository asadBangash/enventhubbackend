const crypto = require("crypto");
const { getEffectiveJazzcash } = require("./paymentSettings.service");

const portalUrl = (cfg) =>
  cfg.sandbox
    ? "https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/"
    : "https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/";

const formatTxnDateTime = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    String(d.getFullYear()) +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
};

const amountMinor = (amountPkr) => Math.round(Number(amountPkr) * 100);

const buildSecureHash = (fields, integritySalt) => {
  const values = Object.keys(fields)
    .filter((k) => k.startsWith("pp_") && k !== "pp_SecureHash" && fields[k] !== "" && fields[k] != null)
    .sort()
    .map((k) => String(fields[k]));
  const message = `${integritySalt}&${values.join("&")}`;
  return crypto.createHmac("sha256", integritySalt).update(message, "utf8").digest("hex").toUpperCase();
};

const verifySecureHash = (fields, integritySalt) => {
  const received = String(fields.pp_SecureHash || "").toUpperCase();
  if (!received) return false;
  const expected = buildSecureHash(fields, integritySalt);
  if (received.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
};

const isEnabled = async () => Boolean(await getEffectiveJazzcash());

const createHostedCheckout = async ({ booking, buyer }) => {
  const cfg = await getEffectiveJazzcash();
  if (!cfg) throw new Error("JazzCash is not configured.");

  const now = new Date();
  const expiry = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const txnRefNo = `EH${booking.id}T${Date.now()}`.slice(0, 20);
  const { backendUrl } = require("../config/env");
  const returnUrl = `${backendUrl}/api/payments/jazzcash/callback`;

  const fields = {
    pp_Version: "2.0",
    pp_TxnType: "MWALLET",
    pp_Language: "EN",
    pp_MerchantID: cfg.merchantId,
    pp_Password: cfg.password,
    pp_SubMerchantID: "",
    pp_BankID: cfg.bankId || "",
    pp_ProductID: cfg.productId || "",
    pp_IsRegisteredCustomer: "No",
    pp_CustomerID: String(buyer.id),
    pp_CustomerEmail: buyer.email,
    pp_CustomerMobile: (buyer.phone || cfg.defaultMobile || "03000000000").replace(/\D/g, "").slice(-11),
    pp_TxnRefNo: txnRefNo,
    pp_Amount: String(amountMinor(booking.amount)),
    pp_TxnCurrency: "PKR",
    pp_TxnDateTime: formatTxnDateTime(now),
    pp_BillReference: `booking-${booking.id}`,
    pp_Description: `EventHub booking ${booking.id}`.slice(0, 100),
    pp_TxnExpiryDateTime: formatTxnDateTime(expiry),
    pp_ReturnURL: returnUrl,
    ppmpf_1: String(booking.id),
    ppmpf_2: String(buyer.id),
    ppmpf_3: "",
    ppmpf_4: "",
    ppmpf_5: "",
  };

  fields.pp_SecureHash = buildSecureHash(fields, cfg.integritySalt);

  return {
    action: portalUrl(cfg),
    method: "POST",
    fields,
    txnRefNo,
    bookingId: booking.id,
  };
};

const isSuccessResponse = (fields) => {
  const code = String(fields.pp_ResponseCode || fields.pp_PaymentResponseCode || "").trim();
  return code === "000" || code === "121" || String(fields.pp_ResponseMessage || "").toLowerCase().includes("success");
};

const parseCallback = (body) => {
  const bookingId = Number(body.ppmpf_1 || body.pp_BillReference?.replace(/^booking-/, ""));
  return { bookingId, txnRefNo: body.pp_TxnRefNo, fields: body };
};

module.exports = {
  isEnabled,
  createHostedCheckout,
  verifySecureHash,
  isSuccessResponse,
  parseCallback,
  getEffectiveJazzcash,
};