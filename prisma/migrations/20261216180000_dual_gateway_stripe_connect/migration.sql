-- AlterTable
ALTER TABLE `Payment` ADD COLUMN `gatewayTxnRef` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `Payment_gatewayTxnRef_key` ON `Payment`(`gatewayTxnRef`);

-- AlterTable
ALTER TABLE `SellerProfile` ADD COLUMN `stripeConnectAccountId` VARCHAR(191) NULL,
    ADD COLUMN `stripeConnectDetailsSubmitted` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `stripeConnectPayoutsEnabled` BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX `SellerProfile_stripeConnectAccountId_key` ON `SellerProfile`(`stripeConnectAccountId`);