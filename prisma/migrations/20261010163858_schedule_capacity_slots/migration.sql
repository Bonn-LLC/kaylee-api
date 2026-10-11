-- CreateTable
CREATE TABLE "StaffShiftTemplate" (
    "id" SERIAL NOT NULL,
    "staffId" INTEGER NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,

    CONSTRAINT "StaffShiftTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffShift" (
    "id" SERIAL NOT NULL,
    "staffId" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,

    CONSTRAINT "StaffShift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StaffDayOff" (
    "id" SERIAL NOT NULL,
    "staffId" INTEGER NOT NULL,
    "date" TEXT NOT NULL,

    CONSTRAINT "StaffDayOff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DaySchedule" (
    "id" SERIAL NOT NULL,
    "date" TEXT NOT NULL,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "slotMinutes" INTEGER,
    "blockedTimes" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "DaySchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalonSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "slotMinutes" INTEGER NOT NULL DEFAULT 60,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalonSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StaffShiftTemplate_staffId_idx" ON "StaffShiftTemplate"("staffId");

-- CreateIndex
CREATE INDEX "StaffShift_date_idx" ON "StaffShift"("date");

-- CreateIndex
CREATE INDEX "StaffShift_staffId_date_idx" ON "StaffShift"("staffId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StaffDayOff_staffId_date_key" ON "StaffDayOff"("staffId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DaySchedule_date_key" ON "DaySchedule"("date");

-- AddForeignKey
ALTER TABLE "StaffShiftTemplate" ADD CONSTRAINT "StaffShiftTemplate_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staffs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffShift" ADD CONSTRAINT "StaffShift_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staffs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffDayOff" ADD CONSTRAINT "StaffDayOff_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staffs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed: cài đặt chung mặc định (bước slot 60 phút như trước đây)
INSERT INTO "SalonSetting" ("id", "slotMinutes", "updatedAt")
SELECT 1, 60, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "SalonSetting" WHERE "id" = 1);

-- Seed: lịch tuần mặc định cho mọi staff đang active — ca 09:00–12:00 và 13:00–18:00
-- mọi ngày trong tuần, tương ứng đúng 8 slot cố định cũ (09,10,11,13,14,15,16,17)
INSERT INTO "StaffShiftTemplate" ("staffId", "weekday", "startTime", "endTime")
SELECT s."id", wd.weekday, ca."startTime", ca."endTime"
FROM "staffs" s
CROSS JOIN (SELECT generate_series(0, 6) AS weekday) wd
CROSS JOIN (VALUES ('09:00', '12:00'), ('13:00', '18:00')) AS ca("startTime", "endTime")
WHERE s."isActive" = true
  AND NOT EXISTS (SELECT 1 FROM "StaffShiftTemplate" t WHERE t."staffId" = s."id");
