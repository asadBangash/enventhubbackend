const prisma = require("../config/db");
const env = require("../config/env");
const { stripe, isEnabled, pkrToStripeAmount } = require("./stripe.service");

const connectEnabled = () => isEnabled() && env.stripe.connectEnabled;

const getSellerConnect = async (sellerId) => {
  const profile = await prisma.sellerProfile.findUnique({ where: { userId: sellerId } });
  return profile;
};

const createOnboardingLink = async (sellerUser) => {
  if (!connectEnabled()) throw new Error("STRIPE_CONNECT_DISABLED");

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
  if (!connectEnabled()) return { skipped: true, reason: "connect_disabled" };
  if (booking.payment?.method !== "STRIPE") return { skipped: true, reason: "not_stripe_payment" };

  const profile = await prisma.sellerProfile.findUnique({ where: { userId: booking.sellerId } });
  if (!profile?.stripeConnectAccountId || !profile.stripeConnectPayoutsEnabled) {
    return { skipped: true, reason: "seller_not_onboarded" };
  }

  const amount = pkrToStripeAmount(sellerNetPkr);
  const transfer = await stripe.transfers.create({
    amount,
    currency: env.stripe.currency,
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