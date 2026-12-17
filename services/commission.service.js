const prisma = require("../config/db");
const env = require("../config/env");

const DEFAULT_KEY = "commission_rate_default";
const CATEGORY_KEY = "commission_rates_by_category";

const parseRate = (raw, fallback) => {
  let n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  if (n > 1) n /= 100;
  if (n > 1) return fallback;
  return n;
};

async function getDefaultRate(tx = prisma) {
  const row = await tx.platformSetting.findUnique({ where: { key: DEFAULT_KEY } });
  return parseRate(row?.value, env.commissionRate);
}

async function getCategoryRates(tx = prisma) {
  const row = await tx.platformSetting.findUnique({ where: { key: CATEGORY_KEY } });
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value);
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch {
    return {};
  }
}

async function getCommissionRateForBooking(booking, tx = prisma) {
  const listing = booking.listingId
    ? await tx.listing.findUnique({ where: { id: booking.listingId }, include: { category: true } })
    : null;
  const byCategory = await getCategoryRates(tx);
  if (listing?.category?.slug && byCategory[listing.category.slug] !== undefined) {
    return parseRate(byCategory[listing.category.slug], await getDefaultRate(tx));
  }
  if (listing?.categoryId && byCategory[String(listing.categoryId)] !== undefined) {
    return parseRate(byCategory[String(listing.categoryId)], await getDefaultRate(tx));
  }
  return getDefaultRate(tx);
}

async function calculateCommission(booking, tx = prisma) {
  const rate = await getCommissionRateForBooking(booking, tx);
  const gross = Number(booking.amount);
  const amount = Math.round(gross * rate * 100) / 100;
  const sellerNet = Math.round((gross - amount) * 100) / 100;
  return { rate, amount, sellerNet };
}

async function ensureCommissionForBooking(booking, tx = prisma) {
  const existing = await tx.commission.findUnique({ where: { bookingId: booking.id } });
  if (existing) return existing;
  const calc = await calculateCommission(booking, tx);
  return tx.commission.create({
    data: {
      bookingId: booking.id,
      rate: calc.rate,
      amount: calc.amount,
      sellerNet: calc.sellerNet,
    },
  });
}

async function setDefaultRate(rate, tx = prisma) {
  const value = String(parseRate(rate, env.commissionRate));
  return tx.platformSetting.upsert({
    where: { key: DEFAULT_KEY },
    create: { key: DEFAULT_KEY, value },
    update: { value },
  });
}

async function setCategoryRates(map, tx = prisma) {
  return tx.platformSetting.upsert({
    where: { key: CATEGORY_KEY },
    create: { key: CATEGORY_KEY, value: JSON.stringify(map || {}) },
    update: { value: JSON.stringify(map || {}) },
  });
}

module.exports = {
  getDefaultRate,
  getCategoryRates,
  getCommissionRateForBooking,
  calculateCommission,
  ensureCommissionForBooking,
  setDefaultRate,
  setCategoryRates,
  DEFAULT_KEY,
  CATEGORY_KEY,
};