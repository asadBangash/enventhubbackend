const Stripe = require("stripe");
const env = require("../config/env");
const prisma = require("../config/db");
const { notify } = require("./notification.service");
const { writeLedger } = require("./ledger.service");
const { getEffectiveStripe } = require("./paymentSettings.service");
const { ensureCommissionForBooking } = require("./commission.service");

const getStripeClient = async () => {
  const cfg = await getEffectiveStripe();
  if (!cfg?.secretKey) return null;
  return new Stripe(cfg.secretKey);
};

const isEnabled = async () => Boolean(await getEffectiveStripe());

const pkrToStripeAmount = async (amountPkr) => {
  const cfg = (await getEffectiveStripe()) || { currency: env.stripe.currency };
  const currency = cfg.currency || env.stripe.currency;
  if (currency === "usd") {
    return Math.max(50, Math.round((Number(amountPkr) / env.stripe.pkrPerUsd) * 100));
  }
  return Math.round(Number(amountPkr) * 100);
};

const ensureCustomer = async (user) => {
  const stripe = await getStripeClient();
  if (!stripe) return null;
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe.customers.create({
    email: user.email,
    name: user.name,
    metadata: { userId: String(user.id) },
  });
  await prisma.user.update({
    where: { id: user.id },
    data: { stripeCustomerId: customer.id },
  });
  return customer.id;
};

const finalizeBookingPayment = async (bookingId, session) => {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { payment: true, commission: true },
  });
  if (!booking) return { ok: false, reason: "booking_not_found" };
  if (booking.payment?.status === "PAID") return { ok: true, alreadyPaid: true };

  try {
    await prisma.$transaction(async (tx) => {
      const key = session?.id ? `stripe_${session.id}` : `stripe_pi_${session.payment_intent}`;
      await tx.payment.create({
        data: {
          bookingId,
          method: "STRIPE",
          amount: booking.amount,
          buyerFee: 0,
          status: "PAID",
          escrowState: "HELD",
          idempotencyKey: key,
          stripeSessionId: session?.id || null,
          stripePaymentIntentId:
            typeof session?.payment_intent === "string" ? session.payment_intent : session?.payment_intent?.id || null,
        },
      });

      await writeLedger(tx, {
        bookingId,
        userId: booking.buyerId,
        entryType: "CUSTOMER_PAYMENT_HELD",
        direction: "DEBIT",
        amount: Number(booking.amount),
        reference: key,
        meta: { escrow: true },
      });

      await ensureCommissionForBooking(booking, tx);

      await notify(booking.sellerId, "payment", `Customer paid for booking #${bookingId} (held in escrow).`, tx);
      await notify(booking.buyerId, "payment", `Your payment for booking #${bookingId} is secured until completion.`, tx);
    });
  } catch (err) {
    if (err.code === "P2002") return { ok: true, alreadyPaid: true };
    throw err;
  }

  return { ok: true };
};

const savePaymentMethodFromSetup = async (userId, paymentMethodId) => {
  const stripe = await getStripeClient();
  if (!stripe || !paymentMethodId) return;
  const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
  if (pm.type !== "card" || !pm.card) return;

  await prisma.$transaction(async (tx) => {
    const count = await tx.buyerPaymentMethod.count({ where: { userId } });
    await tx.buyerPaymentMethod.create({
      data: {
        userId,
        stripePaymentMethodId: pm.id,
        brand: pm.card.brand,
        last4: pm.card.last4,
        expMonth: pm.card.exp_month,
        expYear: pm.card.exp_year,
        isDefault: count === 0,
      },
    });
  });
};

/** Stripe API 2026+: use allowed_payment_method_types instead of payment_method_types. */
const cardCheckoutMethods = () => ({ allowed_payment_method_types: ["card"] });

/** Escrow uses manual capture; session.payment_status may stay unpaid while PI is requires_capture. */
const isCheckoutSessionFulfilled = async (stripe, session) => {
  if (session.payment_status === "paid") return true;
  if (session.status !== "complete") return false;
  let pi = session.payment_intent;
  if (!pi) return false;
  if (typeof pi === "string") {
    pi = await stripe.paymentIntents.retrieve(pi);
  }
  return ["succeeded", "requires_capture", "processing"].includes(pi.status);
};

module.exports = {
  getStripeClient,
  isEnabled,
  ensureCustomer,
  pkrToStripeAmount,
  finalizeBookingPayment,
  savePaymentMethodFromSetup,
  getEffectiveStripe,
  cardCheckoutMethods,
  isCheckoutSessionFulfilled,
};