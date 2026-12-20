const express = require("express");
const admin = require("../controllers/admin.controller");
const users = require("../controllers/adminUsers.controller");
const verification = require("../controllers/adminVerification.controller");
const categories = require("../controllers/adminCategories.controller");
const ops = require("../controllers/adminOps.controller");
const finance = require("../controllers/adminFinance.controller");
const records = require("../controllers/adminRecords.controller");
const payouts = require("../controllers/payout.controller");
const validate = require("../middleware/validate");
const authenticate = require("../middleware/authenticate");
const authorize = require("../middleware/authorize");
const { moderateListingSchema } = require("../validators/listing.validator");
const featured = require("../controllers/adminFeatured.controller");
const {
  setUserStatusSchema,
  verificationDecisionSchema,
  createCategorySchema,
  updateCategorySchema,
  moderateReviewSchema,
  resolveDisputeSchema,
  bulkDeleteSchema,
  adminUpdateUserSchema,
  adminUpdateListingSchema,
  adminUpdateBookingSchema,
  adminUpdatePaymentSchema,
  adminUpdateCommissionSchema,
  adminUpdateOauthSchema,
  adminUpdateEventSchema,
  adminUpdateReviewSchema,
} = require("../validators/admin.validator");

const router = express.Router();

// Everything here is admin only (SRS NFR-05)
router.use(authenticate, authorize("admin"));

router.get("/dashboard", admin.dashboard);

// Users and sellers
router.get("/users", users.listUsers);
router.post("/users/bulk-delete", validate(bulkDeleteSchema), records.bulkDeleteUsers);
router.get("/users/:id", records.getUser);
router.patch("/users/:id", validate(adminUpdateUserSchema), records.updateUser);
router.delete("/users/:id", records.deleteUser);
router.patch("/users/:id/status", validate(setUserStatusSchema), users.setUserStatus);
router.get("/sellers", users.listSellers);
router.patch("/sellers/:id/verification", validate(verificationDecisionSchema), users.decideSellerVerification);

// Seller verification
router.get("/verification", verification.list);
router.get("/verification/:id/document", verification.document);
router.patch("/verification/:id", validate(verificationDecisionSchema), verification.decide);

// Categories
router.get("/categories", categories.list);
router.post("/categories", validate(createCategorySchema), categories.create);
router.patch("/categories/:id", validate(updateCategorySchema), categories.update);
router.delete("/categories/:id", categories.remove);

// Services (listings) and events
router.get("/listings", admin.listListings);
router.post("/listings/bulk-delete", validate(bulkDeleteSchema), records.bulkDeleteListings);
router.get("/listings/:id", records.getListing);
router.patch("/listings/:id", validate(adminUpdateListingSchema), records.updateListing);
router.delete("/listings/:id", records.deleteListing);
router.patch("/listings/:id/status", validate(moderateListingSchema), admin.moderateListing);
router.patch("/listings/:id/featured", featured.setFeatured);
router.get("/events", ops.listEvents);
router.post("/events/bulk-delete", validate(bulkDeleteSchema), records.bulkDeleteEvents);
router.get("/events/:id", records.getEvent);
router.patch("/events/:id", validate(adminUpdateEventSchema), records.updateEvent);
router.delete("/events/:id", records.deleteEvent);

// Reviews and disputes
router.get("/reviews", ops.listReviews);
router.post("/reviews/bulk-delete", validate(bulkDeleteSchema), records.bulkDeleteReviews);
router.get("/reviews/:id", records.getReview);
router.patch("/reviews/:id", validate(adminUpdateReviewSchema), records.updateReview);
router.delete("/reviews/:id", records.deleteReview);
router.patch("/reviews/:id/status", validate(moderateReviewSchema), ops.moderateReview);
router.get("/disputes", ops.listDisputes);
router.post("/disputes/bulk-delete", validate(bulkDeleteSchema), records.bulkDeleteDisputes);
router.get("/disputes/:id", records.getDispute);
router.delete("/disputes/:id", records.deleteDispute);
router.patch("/disputes/:id", validate(resolveDisputeSchema), ops.resolveDispute);


// Money
router.get("/bookings", finance.listBookings);
router.post("/bookings/bulk-delete", validate(bulkDeleteSchema), records.bulkDeleteBookings);
router.get("/bookings/:id", records.getBooking);
router.patch("/bookings/:id", validate(adminUpdateBookingSchema), records.updateBooking);
router.delete("/bookings/:id", records.deleteBooking);
router.get("/payments", finance.listPayments);
router.post("/payments/bulk-delete", validate(bulkDeleteSchema), records.bulkDeletePayments);
router.get("/payments/:id", records.getPayment);
router.patch("/payments/:id", validate(adminUpdatePaymentSchema), records.updatePayment);
router.delete("/payments/:id", records.deletePayment);
router.get("/commissions", finance.listCommissions);
router.post("/commissions/bulk-delete", validate(bulkDeleteSchema), records.bulkDeleteCommissions);
router.get("/commissions/:id", records.getCommission);
router.patch("/commissions/:id", validate(adminUpdateCommissionSchema), records.updateCommission);
router.delete("/commissions/:id", records.deleteCommission);
router.get("/commission-settings", finance.getCommissionSettings);
router.patch("/commission-settings", finance.updateCommissionSettings);
router.get("/payment-settings", finance.getPaymentSettings);
router.patch("/payment-settings", finance.updatePaymentSettings);
router.get("/oauth-settings", finance.getOauthSettings);
router.patch("/oauth-settings", validate(adminUpdateOauthSchema), finance.updateOauthSettings);
router.get("/reports", finance.reports);
router.get("/payouts", payouts.listAdmin);
router.patch("/payouts/:id", payouts.updateAdmin);

// Admin action history
router.get("/audit-logs", ops.listAuditLogs);

module.exports = router;