import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { catalogCategories, catalogServices } from "./catalog-data";

const prisma = new PrismaClient();

async function main() {
  // ----- Tài khoản admin -----
  const username = process.env.ADMIN_USERNAME || "admin";
  const password = process.env.ADMIN_PASSWORD || "Kaylee@2026";
  const passwordHash = await bcrypt.hash(password, 10);

  const admin = await prisma.admin.upsert({
    where: { username },
    update: { passwordHash },
    create: { username, passwordHash },
  });
  console.log(`✔ Tài khoản admin sẵn sàng: "${admin.username}"`);

  // ----- Cài đặt salon: bước slot mặc định 60 phút -----
  await prisma.salonSetting.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, slotMinutes: 90 },
  });
  console.log("✔ Cài đặt salon sẵn sàng: slot 90 phút");
}

main()
  .catch((error) => {
    console.error("Seed thất bại:", error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
