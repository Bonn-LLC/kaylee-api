import { Module } from '@nestjs/common'
import { BookingsController } from './bookings.controller'
import { BookingsService } from './bookings.service'
import { ScheduleModule } from '../schedule/schedule.module'

@Module({
  imports: [ScheduleModule],
  controllers: [BookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
