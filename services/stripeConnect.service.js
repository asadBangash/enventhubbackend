const prisma = require("../config/db");
const env = require("../config/env");
const { getStripeClient, isEnabled, pkrToStripeAmount, getEffectiveStripe } = require("./stripe.service");

const connectEnabled = async () => {
  const cfg = await getEffectiveStripe();
  return Boolean(cfg?.connectEnabled && cfg?.secretKey);
};

const getSellerConnect = async (sellerId) => {
  const profile = await prisma.sellerProfile.findUnique({ where: { userId: sellerId } });
  return profile;
};

const createOnboardingLink = async (sellerUser) => {
  if (!(await connectEnabled())) throw new Error("STRIPE_CONNECT_DISABLED");
  const stripe = await getStripeClient();
  if (!stripe) throw new Error("STRIPE_NOT_CONFIGURED");

  const profile = await prisma.sellerProfile.findUnique({ where: { userId: sellerUser.id } });
  if (!profile) throw new Error("SELLER_PROFILE_REQUIRED");

  let accountId = profile.stripeConnectAccountId;
  if (!accountId) {
    const account = await stripe.accounts.create({
      type: "express",
      email: sellerUser.email,
      metadata: { userId: String(sellerUser.id), businessName: profile.businessName || "" },
      capabilities: {
        transfers: { requested: true },
      },
    });
    accountId = account.id;
    await prisma.sellerProfile.update({
      where: { userId: sellerUser.id },
      data: { stripeConnectAccountId: accountId },
    });
  }

  const link = await stripe.accountLinks.create({
    account: accountId,
    refresh_url: `${env.clientUrl}/seller/earnings?connect=refresh`,
    return_url: `${env.clientUrl}/seller/earnings?connect=done`,
    type: "account_onboarding",
  });

  return { url: link.url, accountId };
};

const refreshAccountFlags = async (accountId) => {
  const stripe = await getStripeClient();
  if (!stripe || !accountId) return;
  const account = await stripe.accounts.retrieve(accountId);
  await prisma.sellerProfile.updateMany({
    where: { stripeConnectAccountId: accountId },
    data: {
      stripeConnectDetailsSubmitted: Boolean(account.details_submitted),
      stripeConnectPayoutsEnabled: Boolean(account.payouts_enabled),
    },
  });
};

const transferSellerNet = async (booking, sellerNetPkr) => {
  if (!(await connectEnabled())) return { skipped: true, reason: "connect_disabled" };
  if (booking.payment?.method !== "STRIPE") return { skipped: true, reason: "not_stripe_payment" };

  const profile = await prisma.sellerProfile.findUnique({ where: { userId: booking.sellerId } });
  if (!profile?.stripeConnectAccountId || !profile.stripeConnectPayoutsEnabled) {
    return { skipped: true, reason: "seller_not_onboarded" };
  }

  const stripe = await getStripeClient();
  const cfg = await getEffectiveStripe();
  if (!stripe || !cfg) return { skipped: true, reason: "stripe_not_configured" };

  const amount = await pkrToStripeAmount(sellerNetPkr);
  const transfer = await stripe.transfers.create({
    amount,
    currency: cfg.currency,
    destination: profile.stripeConnectAccountId,
    transfer_group: `booking_${booking.id}`,
    metadata: { bookingId: String(booking.id), sellerId: String(booking.sellerId) },
  });

  return { ok: true, transferId: transfer.id };
};

module.exports = {
  connectEnabled,
  createOnboardingLink,
  refreshAccountFlags,
  transferSellerNet,
  getSellerConnect,
};