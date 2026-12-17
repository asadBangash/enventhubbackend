const env = require("../config/env");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const parseId = require("../utils/parseId");
const { sendSuccess } = require("../utils/apiResponse");
const prisma = require("../config/db");
const jazzcash = require("../services/jazzcash.service");
const easypaisa = require("../services/easypaisa.service");
const { finalizeGatewayPayment, markGatewayProcessing } = require("../services/paymentFinalize.service");
const assertPayableBooking = require("../utils/assertPayableBooking");

const redirectOutcome = (bookingId, gateway, ok, message) => {
  const params = new URLSearchParams({
    bookingId: String(bookingId),
    gateway,
    status: ok ? "success" : "failed",
  });
  if (message) params.set("message", message.slice(0, 200));
  return `${env.clientUrl}/buyer/payment/success?${params}`;
};

const startJazzCash = asyncHandler(async (req, res) => {
  if (!(await jazzcash.isEnabled())) throw new AppError("JazzCash is not configured. Enable it in admin Payment gateways.", 503);
  const bookingId = parseId(req.body.bookingId, "Booking is required.");
  const booking = await assertPayableBooking(bookingId, req.user.id);
  const checkout = await jazzcash.createHostedCheckout({ booking, buyer: req.user });
  const idempotencyKey = `jazzcash_${checkout.txnRefNo}`;
  await markGatewayProcessing(booking.id, "JAZZCASH", checkout.txnRefNo, idempotencyKey);
  sendSuccess(res, checkout, "Submit the form to JazzCash to pay.");
});

const startEasyPaisa = asyncHandler(async (req, res) => {
  if (!(await easypaisa.isEnabled())) throw new AppError("EasyPaisa is not configured. Enable it in admin Payment gateways.", 503);
  const bookingId = parseId(req.body.bookingId, "Booking is required.");
  const booking = await assertPayableBooking(bookingId, req.user.id);
  const checkout = await easypaisa.createHostedCheckout({ booking, buyer: req.user });
  const idempotencyKey = `easypaisa_${checkout.orderRefNum}`;
  await markGatewayProcessing(booking.id, "EASYPAISA", checkout.orderRefNum, idempotencyKey);
  sendSuccess(res, checkout, "Submit the form to EasyPaisa to pay.");
});

const jazzcashCallback = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const cfg = await jazzcash.getEffectiveJazzcash();
  if (!cfg) return res.redirect(redirectOutcome(0, "jazzcash", false, "Gateway disabled"));

  if (!jazzcash.verifySecureHash(body, cfg.integritySalt)) {
    const { bookingId } = jazzcash.parseCallback(body);
    return res.redirect(redirectOutcome(bookingId || 0, "jazzcash", false, "Invalid signature"));
  }

  const { bookingId, txnRefNo } = jazzcash.parseCallback(body);
  if (!bookingId) return res.redirect(redirectOutcome(0, "jazzcash", false, "Invalid booking"));

  if (jazzcash.isSuccessResponse(body)) {
    await finalizeGatewayPayment({
      bookingId,
      method: "JAZZCASH",
      idempotencyKey: `jazzcash_${txnRefNo}`,
      gatewayTxnRef: txnRefNo,
      meta: { responseCode: body.pp_ResponseCode },
    });
    return res.redirect(redirectOutcome(bookingId, "jazzcash", true));
  }

  await prisma.payment.updateMany({
    where: { bookingId, status: "PROCESSING" },
    data: { status: "FAILED" },
  });
  return res.redirect(redirectOutcome(bookingId, "jazzcash", false, body.pp_ResponseMessage || "Payment declined"));
});

const easypaisaCallback = asyncHandler(async (req, res) => {
  const body = req.body || {};
  if (!(await easypaisa.isEnabled())) return res.redirect(redirectOutcome(0, "easypaisa", false, "Gateway disabled"));

  const { bookingId, orderRefNum } = easypaisa.parseCallback(body);
  if (!bookingId) return res.redirect(redirectOutcome(0, "easypaisa", false, "Invalid booking"));

  if (easypaisa.isSuccessResponse(body)) {
    await finalizeGatewayPayment({
      bookingId,
      method: "EASYPAISA",
      idempotencyKey: `easypaisa_${orderRefNum}`,
      gatewayTxnRef: orderRefNum,
      meta: { status: body.status },
    });
    return res.redirect(redirectOutcome(bookingId, "easypaisa", true));
  }

  await prisma.payment.updateMany({
    where: { bookingId, status: "PROCESSING" },
    data: { status: "FAILED" },
  });
  return res.redirect(redirectOutcome(bookingId, "easypaisa", false, body.desc || "Payment declined"));
});

module.exports = { startJazzCash, startEasyPaisa, jazzcashCallback, easypaisaCallback };