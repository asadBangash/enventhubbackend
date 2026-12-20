const prisma = require("../config/db");
const AppError = require("../utils/AppError");
const asyncHandler = require("../utils/asyncHandler");
const parseId = require("../utils/parseId");
const { sendSuccess } = require("../utils/apiResponse");
const { toListing } = require("../utils/serializers");
const { listingInclude } = require("../utils/includes");
const { getMonthSlots } = require("../services/availability.service");

const findSeller = async (idParam) => {
  const id = parseId(idParam, "Provider not found.");
  const user = await prisma.user.findFirst({
    where: { id, role: "seller", status: "active", deletedAt: null },
    include: { sellerProfile: true },
  });
  if (!user || !user.sellerProfile) throw new AppError("Provider not found.", 404);
  return user;
};

// GET /api/sellers/:id   (:id is the seller's user id, the same as listing.sellerId)
const getProfile = asyncHandler(async (req, res) => {
  const user = await findSeller(req.params.id);
  const p = user.sellerProfile;
    // Count a profile view (every visit counts, including your own)
  prisma.sellerProfile
    .update({ where: { userId: user.id }, data: { profileViews: { increment: 1 } } })
    .catch(() => {});

  const [listings, portfolio, rating] = await Promise.all([
    prisma.listing.findMany({
      where: { sellerId: user.id, status: "APPROVED", deletedAt: null },
      include: listingInclude,
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.portfolioItem.findMany({
      where: { sellerId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.review.aggregate({
      where: { sellerId: user.id, status: "PUBLISHED", deletedAt: null },
      _avg: { rating: true },
      _count: true,
    }),
  ]);

  sendSuccess(res, {
    id: user.id,
    businessName: p.businessName,
    description: p.description,
    location: p.location,
    serviceAreas: p.serviceAreas,
    experienceYears: p.experienceYears,
    website: p.website,
    logoUrl: p.logoUrl,
    coverUrl: p.coverUrl,
    isVerified: p.isVerified,
    memberSince: user.createdAt.toISOString(),
    rating: {
      average: rating._avg.rating ? Math.round(rating._avg.rating * 10) / 10 : null,
      count: rating._count,
    },
    services: listings.map(toListing),
    portfolio: portfolio.map((item) => ({
      id: item.id,
      imageUrl: item.imageUrl,
      title: item.title,
      description: item.description,
    })),
  });
});

// GET /api/sellers/:id/availability?month=2027-03
const getAvailability = asyncHandler(async (req, res) => {
  const user = await findSeller(req.params.id);
  sendSuccess(res, await getMonthSlots(user.id, req.query.month));
});

// GET /api/sellers/featured/list?limit=6
const listFeatured = asyncHandler(async (req, res) => {
  const take = Math.min(Math.max(Number(req.query.limit) || 6, 1), 12);
  const rows = await prisma.sellerProfile.findMany({
    where: {
      isVerified: true,
      user: { status: "active", deletedAt: null, role: "seller" },
    },
    include: {
      user: { select: { id: true, name: true, avatarUrl: true } },
      primaryCategory: { select: { name: true } },
    },
    orderBy: [{ profileViews: "desc" }, { createdAt: "desc" }],
    take,
  });

  const sellerIds = rows.map((r) => r.userId);
  const [ratings, bookings] = await Promise.all([
    prisma.review.groupBy({
      by: ["sellerId"],
      where: { sellerId: { in: sellerIds }, status: "PUBLISHED", deletedAt: null },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.booking.groupBy({
      by: ["sellerId"],
      where: { sellerId: { in: sellerIds }, status: "COMPLETED", deletedAt: null },
      _count: { _all: true },
    }),
  ]);
  const ratingOf = Object.fromEntries(ratings.map((r) => [r.sellerId, r]));
  const bookingOf = Object.fromEntries(bookings.map((b) => [b.sellerId, b._count._all]));

  sendSuccess(
    res,
    rows.map((p) => {
      const r = ratingOf[p.userId];
      return {
        id: p.userId,
        name: p.businessName || p.user.name,
        specialty: p.primaryCategory?.name || "Event services",
        location: p.location,
        logoUrl: p.logoUrl || p.user.avatarUrl,
        rating: r?._avg.rating ? Math.round(r._avg.rating * 10) / 10 : null,
        reviewCount: r?._count._all || 0,
        completedEvents: bookingOf[p.userId] || 0,
      };
    })
  );
});

module.exports = { getProfile, getAvailability, listFeatured };