-- Wipe EventHub schema so you can run: npx prisma migrate deploy
-- Run in phpMyAdmin (SQL tab) on database u845844678_eventhub, or:
--   mysql -h 127.0.0.1 -u USER -p u845844678_eventhub < prisma/scripts/wipe-database.sql

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS `AuditLog`;
DROP TABLE IF EXISTS `Dispute`;
DROP TABLE IF EXISTS `Notification`;
DROP TABLE IF EXISTS `Message`;
DROP TABLE IF EXISTS `Conversation`;
DROP TABLE IF EXISTS `Review`;
DROP TABLE IF EXISTS `Commission`;
DROP TABLE IF EXISTS `PayoutRequest`;
DROP TABLE IF EXISTS `SellerPayoutMethod`;
DROP TABLE IF EXISTS `BuyerPaymentMethod`;
DROP TABLE IF EXISTS `Payment`;
DROP TABLE IF EXISTS `Booking`;
DROP TABLE IF EXISTS `Offer`;
DROP TABLE IF EXISTS `ServiceRequest`;
DROP TABLE IF EXISTS `EventService`;
DROP TABLE IF EXISTS `Event`;
DROP TABLE IF EXISTS `VerificationRequest`;
DROP TABLE IF EXISTS `AvailabilitySlot`;
DROP TABLE IF EXISTS `PortfolioItem`;
DROP TABLE IF EXISTS `Package`;
DROP TABLE IF EXISTS `ListingImage`;
DROP TABLE IF EXISTS `Listing`;
DROP TABLE IF EXISTS `PasswordResetToken`;
DROP TABLE IF EXISTS `Category`;
DROP TABLE IF EXISTS `SellerProfile`;
DROP TABLE IF EXISTS `User`;
DROP TABLE IF EXISTS `_prisma_migrations`;

SET FOREIGN_KEY_CHECKS = 1;