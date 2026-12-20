ALTER TABLE `Event` ADD COLUMN `deletedAt` DATETIME(3) NULL;
ALTER TABLE `Review` ADD COLUMN `deletedAt` DATETIME(3) NULL;
ALTER TABLE `Dispute` ADD COLUMN `deletedAt` DATETIME(3) NULL;

CREATE INDEX `Event_deletedAt_idx` ON `Event`(`deletedAt`);
CREATE INDEX `Review_deletedAt_idx` ON `Review`(`deletedAt`);
CREATE INDEX `Dispute_deletedAt_idx` ON `Dispute`(`deletedAt`);