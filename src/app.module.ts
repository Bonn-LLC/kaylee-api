import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { PrismaModule } from './prisma/prisma.module'
import { ApiScopeGuard } from './common/guards/api-scope.guard'
import { AuthModule } from './auth/auth.module'
import { BookingsModule } from './bookings/bookings.module'
import { CatalogModule } from './catalog/catalog.module'
import { StatsModule } from './stats/stats.module'
import { PublicModule } from './public/public.module'
import { StaffModule } from './staff/staff.module'
import { UploadsModule } from './uploads/uploads.module'
import { ScheduleModule } from './schedule/schedule.module'

@Module({
  imports: [
    // Chống brute-force: mặc định 100 req/phút, riêng /api/login chỉ 5 lần/15 phút
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60 * 1000, limit: 100 }]),
    PrismaModule,
    AuthModule,
    BookingsModule,
    CatalogModule,
    StatsModule,
    StaffModule,
    UploadsModule,
    ScheduleModule,
    PublicModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: ApiScopeGuard },
  ],
})
export class AppModule {}
