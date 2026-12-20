ALTER TABLE `User` ADD COLUMN `deletedAt` DATETIME(3) NULL;
ALTER TABLE `Listing` ADD COLUMN `deletedAt` DATETIME(3) NULL;
ALTER TABLE `Booking` ADD COLUMN `deletedAt` DATETIME(3) NULL;
ALTER TABLE `Payment` ADD COLUMN `deletedAt` DATETIME(3) NULL;
ALTER TABLE `Commission` ADD COLUMN `deletedAt` DATETIME(3) NULL;

CREATE INDEX `User_deletedAt_idx` ON `User`(`deletedAt`);
CREATE INDEX `Listing_deletedAt_idx` ON `Listing`(`deletedAt`);
CREATE INDEX `Booking_deletedAt_idx` ON `Booking`(`deletedAt`);
CREATE INDEX `Payment_deletedAt_idx` ON `Payment`(`deletedAt`);
CREATE INDEX `Commission_deletedAt_idx` ON `Commission`(`deletedAt`);

-- Clear marketplace transactional data (soft delete). Admin accounts stay active.
UPDATE `Commission` SET `deletedAt` = CURRENT_TIMESTAMP(3) WHERE `deletedAt` IS NULL;
UPDATE `Payment` SET `deletedAt` = CURRENT_TIMESTAMP(3) WHERE `deletedAt` IS NULL;
UPDATE `Booking` SET `deletedAt` = CURRENT_TIMESTAMP(3) WHERE `deletedAt` IS NULL;
UPDATE `Listing` SET `deletedAt` = CURRENT_TIMESTAMP(3) WHERE `deletedAt` IS NULL;
UPDATE `User` SET `deletedAt` = CURRENT_TIMESTAMP(3), `status` = 'suspended' WHERE `role` != 'admin' AND `deletedAt` IS NULL;