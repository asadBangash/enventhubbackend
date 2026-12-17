const prisma = require("../config/db");
const env = require("../config/env");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/apiResponse");
const { toBooking } = require("../utils/serializers");
const { bookingInclude } = require("../utils/includes");
const assertPayableBooking = require("../utils/assertPayableBooking");
const { abandonInProgressPayment } = assertPayableBooking;
const { notify } = require("../services/notification.service");
const { writeLedger } = require("../services/ledger.service");
const {
  getStripeClient,
  isEnabled,
  ensureCustomer,
  pkrToStripeAmount,
  finalizeBookingPayment,
  getEffectiveStripe,
  cardCheckoutMethods,
  isCheckoutSessionFulfilled,
} = require("../services/stripe.service");
const jazzcash = require("../services/jazzcash.service");
const easypaisa = require("../services/easypaisa.service");
const { connectEnabled } = require("../services/stripeConnect.service");
const { isDemoEnabled } = require("../services/paymentSettings.service");

const toPayment = (p) => ({
  id: p.id,
  bookingId: p.bookingId,
  method: p.method,
  amount: Number(p.amount),
  buyerFee: Number(p.buyerFee),
  status: p.status,
});

// GET /api/payments/config
const config = asyncHandler(async (req, res) => {
  const stripeCfg = await getEffectiveStripe();
  const demoOn = await isDemoEnabled();
  sendSuccess(res, {
    stripeEnabled: Boolean(stripeCfg),
    publishableKey: stripeCfg?.publishableKey || "",
    currency: stripeCfg?.currency || env.stripe.currency,
    jazzcashEnabled: await jazzcash.isEnabled(),
    easypaisaEnabled: await easypaisa.isEnabled(),
    stripeConnectEnabled: await connectEnabled(),
    demoEnabled: demoOn,
    /** Demo / test checkout uses real Stripe Checkout (test cards), not a fake DB payment. */
    demoUsesStripe: demoOn && Boolean(stripeCfg),
    stripeKeysMissing: demoOn && !stripeCfg,
    stripeTestCardHint: "4242 4242 4242 4242 · any future expiry · any CVC",
    pkrCheckout: true,
  });
});

const abandonPayment = asyncHandler(async (req, res) => {
  const { bookingId } = req.body;
  const released = await abandonInProgressPayment(Number(bookingId), req.user.id);
  sendSuccess(res, { released }, released ? "Payment attempt cancelled. You can pay again." : "Nothing to cancel.");
});

// POST /api/payments/checkout  (buyer)
const createCheckout = asyncHandler(async (req, res) => {
  const stripeCfg = await getEffectiveStripe();
  if (!stripeCfg) throw new AppError("Stripe is not configured. Ask admin to enable it in Payment gateways.", 503);

  const { bookingId } = req.body;
  const booking = await assertPayableBooking(bookingId, req.user.id);
  const customerId = await ensureCustomer(req.user);
  const stripe = await getStripeClient();

  const amount = await pkrToStripeAmount(booking.amount);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: customerId,
    ...cardCheckoutMethods(),
    payment_intent_data: { capture_method: "manual" },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: stripeCfg.currency,
          unit_amount: amount,
          product_data: {
            name: booking.listing?.title || `Booking #${booking.id}`,
            description: `EventHub — secure escrow for booking #${booking.id} (released after event completion)`,
          },
        },
      },
    ],
    metadata: {
      bookingId: String(booking.id),
      buyerId: String(req.user.id),
      purpose: "booking_payment",
    },
    success_url: `${env.clientUrl}/buyer/payment/success?bookingId=${booking.id}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.clientUrl}/buyer/payment?bookingId=${booking.id}&cancelled=1`,
  });

  sendSuccess(res, { url: session.url, sessionId: session.id }, "Redirect to Stripe to complete payment.");
});

// POST /api/payments/confirm-session  (buyer)
const confirmSession = asyncHandler(async (req, res) => {
  if (!(await isEnabled())) throw new AppError("Stripe is not configured.", 503);
  const { sessionId, bookingId } = req.body;
  const existing = await prisma.booking.findUnique({ where: { id: bookingId }, include: bookingInclude });
  if (!existing || existing.buyerId !== req.user.id) throw new AppError("Booking not found.", 404);
  if (existing.payment?.status === "PAID") {
    return sendSuccess(res, { booking: toBooking(existing, "buyer") }, "Payment already confirmed.");
  }

  await assertPayableBooking(bookingId, req.user.id);
  const stripe = await getStripeClient();

  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent"] });
  if (session.metadata?.bookingId !== String(bookingId)) {
    throw new AppError("This checkout session does not match the booking.", 400);
  }
  if (!(await isCheckoutSessionFulfilled(stripe, session))) {
    throw new AppError("Payment is not completed yet.", 409);
  }

  await finalizeBookingPayment(bookingId, session);
  const fresh = await prisma.booking.findUnique({ where: { id: bookingId }, include: bookingInclude });
  sendSuccess(res, { booking: toBooking(fresh, "buyer") }, "Payment confirmed.");
});

// POST /api/payments (buyer) — demo / test payment (admin-controlled)
const createDemo = asyncHandler(async (req, res) => {
  if (!(await isDemoEnabled())) {
    throw new AppError("Demo payments are disabled. Use a configured gateway or ask admin to enable demo mode.", 503);
  }

  const { bookingId, idempotencyKey } = req.body;
  const booking = await assertPayableBooking(bookingId, req.user.id);

  if (booking.payment) {
    if (booking.payment.idempotencyKey === idempotencyKey) {
      return sendSuccess(
        res,
        { payment: toPayment(booking.payment), booking: toBooking(booking, "buyer") },
        "Payment already processed."
      );
    }
    throw new AppError("This booking is already paid.", 409);
  }

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.create({
      data: {
        bookingId,
        method: "DEMO",
        amount: booking.amount,
        buyerFee: 0,
        status: "PAID",
        escrowState: "HELD",
        idempotencyKey,
      },
    });

    await writeLedger(tx, {
      bookingId,
      userId: booking.buyerId,
      entryType: "CUSTOMER_PAYMENT_HELD",
      direction: "DEBIT",
      amount: Number(booking.amount),
      reference: idempotencyKey,
      meta: { escrow: true, demo: true },
    });
    await notify(booking.sellerId, "payment", `Demo payment received for booking #${bookingId}.`, tx);
    await notify(booking.buyerId, "payment", `Demo payment recorded for booking #${bookingId}.`, tx);

    const fresh = await tx.booking.findUnique({ where: { id: bookingId }, include: bookingInclude });
    return { payment, booking: fresh };
  });

  sendSuccess(
    res,
    { payment: toPayment(result.payment), booking: toBooking(result.booking, "buyer") },
    "Demo payment recorded (escrow held until event completion).",
    201
  );
});

// Stripe webhook handler (mounted with raw body)
const handleWebhook = async (req, res) => {
  const stripe = await getStripeClient();
  const stripeCfg = await getEffectiveStripe();
  if (!stripe) return res.status(503).send("Stripe not configured");
  const sig = req.headers["stripe-signature"];
  let event;
  try {
    event = stripeCfg?.webhookSecret
      ? stripe.webhooks.constructEvent(req.body, sig, stripeCfg.webhookSecret)
      : JSON.parse(req.body.toString());
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    if (event.type === "account.updated") {
      const { refreshAccountFlags } = require("../services/stripeConnect.service");
      await refreshAccountFlags(event.data.object.id);
    }
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      if (session.metadata?.purpose === "booking_payment" && session.metadata?.bookingId) {
        await finalizeBookingPayment(Number(session.metadata.bookingId), session);
      }
      if (session.metadata?.purpose === "save_card" && session.metadata?.userId) {
        const { savePaymentMethodFromSetup } = require("../services/stripe.service");
        const pmId =
          typeof session.setup_intent === "string"
            ? (await stripe.setupIntents.retrieve(session.setup_intent)).payment_method
            : session.setup_intent?.payment_method;
        if (typeof pmId === "string") {
          await savePaymentMethodFromSetup(Number(session.metadata.userId), pmId);
        }
      }
    }
  } catch (err) {
    console.error("Stripe webhook handler error:", err);
    return res.status(500).send("Webhook handler failed");
  }

  res.json({ received: true });
};

module.exports = {
  config,
  createCheckout,
  confirmSession,
  createDemo,
  abandonPayment,
  handleWebhook,
  toPayment,
};