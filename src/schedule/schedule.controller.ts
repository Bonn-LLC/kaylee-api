import { Controller, Delete, Get, Put, Query, Req } from '@nestjs/common'
import { ScheduleService } from './schedule.service'
import { Admin, Staff } from '../common/decorators/api-scope.decorator'
import type { AdminRequest } from '../common/guards/api-scope.guard'

/**
 * Quản lý lịch làm việc & slot.
 * Mặc định @Admin — duy nhất GET /today là @Staff (staff xem hôm nay ai làm).
 */
@Controller('api/schedule')
@Admin()
export class ScheduleController {
  constructor(private scheduleService: ScheduleService) {}

  @Get('settings')
  getSettings() {
    return this.scheduleService.getSetting()
  }

  @Put('settings')
  putSettings(@Req() req: AdminRequest) {
    return this.scheduleService.putSettings(req.body)
  }

  @Get('templates')
  getTemplates() {
    return this.scheduleService.getTemplates()
  }

  @Put('templates')
  putTemplates(@Query('staffId') staffId: string | undefined, @Req() req: AdminRequest) {
    return this.scheduleService.putTemplates(req.body, staffId)
  }

  @Get('day')
  getDay(@Query('date') date?: string) {
    return this.scheduleService.getDayDetail(date ?? '')
  }

  @Put('day')
  putDay(@Query('date') date?: string, @Req() req?: AdminRequest) {
    return this.scheduleService.putDay(date ?? '', req!.body)
  }

  @Delete('day')
  removeDay(@Query('date') date?: string) {
    return this.scheduleService.removeDayOverride(date ?? '')
  }

  /** @Staff — hôm nay ai làm (card trên dashboard staff) */
  @Staff()
  @Get('today')
  today(@Req() req: AdminRequest) {
    return this.scheduleService.getTodayRoster(req.staff?.username ?? null)
  }
}
