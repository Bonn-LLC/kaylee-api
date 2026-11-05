# Kaylee API

Backend API (NestJS + Prisma + PostgreSQL) cho **Kaylee Beauty Studio** — một service duy nhất phục vụ cả hai frontend:

- `kaylee-admin` — dashboard quản trị (Vercel)
- `kaylee-beauty-studio` — website đặt lịch cho khách (Vercel)

Tách ra từ backend Next.js App Router cũ của hai repo trên, giữ nguyên API path và response shape để frontend chỉ cần đổi base URL.

## Phân quyền bằng decorator

Mọi endpoint **mặc định yêu cầu admin** (guard toàn cục `ApiScopeGuard` đọc session từ cookie `kaylee_admin_session` — HMAC-SHA256 + `AUTH_SECRET`, TTL 7 ngày). API dành cho khách được mở bằng `@Public()`:

| Decorator   | Ý nghĩa                             | Endpoint                                                                                                                                       |
| ----------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `@Public()` | API user/khách, không cần đăng nhập | `GET /api/services`, `GET /api/availability`, `POST /api/bookings`, `GET /api/bill/:token`, `POST /api/login`, `POST /api/logout`              |
| `@Admin()`  | API quản trị (cũng là mặc định)     | `GET/PATCH/DELETE /api/bookings…`, `POST /api/bookings/:id/share`, `GET/POST/PATCH/DELETE /api/catalog…`, `GET /api/stats`, `GET /api/auth/me` |

`POST /api/bookings` dùng chung cho cả hai: có session admin → tạo lịch `WALKIN` (được bỏ trống SĐT, cho phép note/status); không có session → tạo lịch `ONLINE` (bắt buộc SĐT, status luôn `PENDING`).

## Chạy local

```bash
tạo file .env         # điền DATABASE_URL, AUTH_SECRET (xem khối biến môi trường ở mục Deploy bên dưới)
npm install            # tự chạy prisma generate
npx prisma migrate deploy
npm run db:seed        # tạo tài khoản admin + catalog mẫu (idempotent)
npm run start:dev
```

API chạy tại `http://localhost:3001`.

## Deploy (Docker / VPS)

```bash
docker build -t kaylee-api .
docker run -d --env-file .env -p 3001:3001 kaylee-api
```

Container tự chạy `prisma migrate deploy` trước khi start. Nếu frontend chạy ở origin khác API (khác port cũng tính) thì đặt:

```
FRONTEND_URLS=https://admin.kaylee.vn,https://kaylee.vn
BILL_BASE_URL=https://kaylee.vn
```

và phía frontend fetch với `credentials: 'include'`.

## Cấu trúc

```
src/
  main.ts                 # bootstrap: cookie-parser, CORS (credentials: true)
  app.module.ts           # ThrottlerGuard + ApiScopeGuard toàn cục
  common/
    decorators/api-scope.decorator.ts  # @Public() / @Admin()
    guards/api-scope.guard.ts          # guard mặc-định-yêu-cầu-admin
    utils/booking.util.ts              # validation booking (port từ Next.js cũ)
    utils/catalog.util.ts              # validation catalog
  auth/                   # POST /api/login, POST /api/logout, GET /api/auth/me
  bookings/               # @Admin CRUD + share; @Public POST /api/bookings
  catalog/                # @Admin CRUD danh mục & dịch vụ
  stats/                  # @Admin thống kê theo tháng
  public/                 # @Public: services, availability, bill/:token
prisma/
  schema.prisma           # nguồn duy nhất của DB (migration sống ở đây)
  seed.ts / catalog-data.ts
scripts/convert-prices.mjs # script một lần: đổi giá "400k" → "400.000"
```
