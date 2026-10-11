import { Module } from '@nestjs/common'
import { PublicController } from './public.controller'
import { PublicService } from './public.service'
import { ScheduleModule } from '../schedule/schedule.module'

@Module({
  imports: [ScheduleModule],
  controllers: [PublicController],
  providers: [PublicService],
})
export class PublicModule {}
