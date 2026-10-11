-- Khoảng nghỉ cố định lặp lại mỗi ngày (VD nghỉ trưa), dạng 'HH:MM-HH:MM'
ALTER TABLE "SalonSetting" ADD COLUMN "breakTimes" TEXT[] DEFAULT ARRAY[]::TEXT[];
