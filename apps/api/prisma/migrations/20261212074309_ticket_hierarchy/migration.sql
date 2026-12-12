-- CreateEnum
CREATE TYPE "TaskType" AS ENUM ('EPIC', 'FEATURE', 'STORY', 'TASK', 'BUG');

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "parentId" TEXT,
ADD COLUMN     "type" "TaskType" NOT NULL DEFAULT 'TASK';

-- CreateIndex
CREATE INDEX "Task_parentId_idx" ON "Task"("parentId");

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: tickets already in each project's last column count as done since their last update.
UPDATE "Task" t
SET "completedAt" = t."updatedAt"
FROM "Column" c
WHERE c."id" = t."columnId"
  AND c."position" = (SELECT MAX(c2."position") FROM "Column" c2 WHERE c2."projectId" = c."projectId");
