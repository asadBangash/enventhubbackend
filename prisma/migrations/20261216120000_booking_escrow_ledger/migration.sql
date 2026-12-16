-- Booking escrow, completion confirmation, platform settings, ledger

ALTER TABLE `Payment` MODIFY `status` ENUM('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'REFUNDED') NOT NULL DEFAULT 'PENDING';
ALTER TABLE `PayoutRequest` MODIFY `status` ENUM('PENDING', 'PROCESSING', 'APPROVED', 'PAID', 'REJECTED', 'FAILED', 'ON_HOLD') NOT NULL DEFAULT 'PENDING';

ALTER TABLE `Booking`
  ADD COLUMN `eventTime` VARCHAR(32) NULL,
  ADD COLUMN `location` VARCHAR(255) NULL,
  ADD COLUMN `requirements` TEXT NULL,
  ADD COLUMN `eventPhase` VARCHAR(32) NOT NULL DEFAULT 'UPCOMING',
  ADD COLUMN `awaitingBuyerConfirmation` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `buyerConfirmedAt` DATETIME(3) NULL,
  ADD COLUMN `rejectedReason` TEXT NULL;

ALTER TABLE `Payment`
  ADD COLUMN `capturedAt` DATETIME(3) NULL,
  ADD COLUMN `escrowState` VARCHAR(24) NOT NULL DEFAULT 'NONE';

ALTER TABLE `PayoutRequest`
  ADD COLUMN `bookingId` INTEGER NULL,
  ADD COLUMN `failureReason` TEXT NULL,
  ADD UNIQUE INDEX `PayoutRequest_bookingId_key`(`bookingId`);

ALTER TABLE `PayoutRequest` ADD CONSTRAINT `PayoutRequest_bookingId_fkey`
  FOREIGN KEY (`bookingId`) REFERENCES `Booking`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `PlatformSetting` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `key` VARCHAR(64) NOT NULL,
  `value` TEXT NOT NULL,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `PlatformSetting_key_key`(`key`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `FinancialLedger` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `bookingId` INTEGER NULL,
  `userId` INTEGER NULL,
  `entryType` VARCHAR(48) NOT NULL,
  `direction` VARCHAR(8) NOT NULL,
  `amount` DECIMAL(12, 2) NOT NULL,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'PKR',
  `reference` VARCHAR(191) NULL,
  `meta` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `FinancialLedger_bookingId_idx`(`bookingId`),
  INDEX `FinancialLedger_userId_idx`(`userId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `FinancialLedger` ADD CONSTRAINT `FinancialLedger_bookingId_fkey`
  FOREIGN KEY (`bookingId`) REFERENCES `Booking`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO `PlatformSetting` (`key`, `value`, `updatedAt`)
VALUES ('commission_rate_default', '0.10', NOW(3))
ON DUPLICATE KEY UPDATE `value` = VALUES(`value`);