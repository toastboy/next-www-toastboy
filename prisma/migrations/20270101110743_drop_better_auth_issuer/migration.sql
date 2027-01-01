/*
  Warnings:

  - You are about to drop the column `issuer` on the `account` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX `account_issuer_accountId_uidx` ON `account`;

-- DropIndex
DROP INDEX `account_userId_idx` ON `account`;

-- DropIndex
DROP INDEX `session_userId_idx` ON `session`;

-- AlterTable
ALTER TABLE `account` DROP COLUMN `issuer`;

-- CreateIndex
CREATE INDEX `account_userId_idx` ON `account`(`userId`(191));

-- CreateIndex
CREATE INDEX `session_userId_idx` ON `session`(`userId`(191));
