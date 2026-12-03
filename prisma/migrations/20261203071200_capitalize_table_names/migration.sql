-- Rename tables in-place without data loss
ALTER TABLE "staffs" RENAME TO "Staffs";
ALTER TABLE "categories" RENAME TO "Categories";
ALTER TABLE "services" RENAME TO "Services";

-- Rename constraints to stay in sync with Prisma schema naming
ALTER TABLE "Staffs" RENAME CONSTRAINT "staffs_pkey" TO "Staffs_pkey";
ALTER TABLE "Categories" RENAME CONSTRAINT "categories_pkey" TO "Categories_pkey";
ALTER TABLE "Services" RENAME CONSTRAINT "services_pkey" TO "Services_pkey";
ALTER TABLE "Services" RENAME CONSTRAINT "services_categoryId_fkey" TO "Services_categoryId_fkey";

-- Rename indexes to stay in sync with Prisma schema naming
ALTER INDEX "staffs_username_key" RENAME TO "Staffs_username_key";
ALTER INDEX "categories_name_key" RENAME TO "Categories_name_key";
ALTER INDEX "services_categoryId_idx" RENAME TO "Services_categoryId_idx";

