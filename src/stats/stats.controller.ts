import { Controller, Get, Query } from '@nestjs/common'
import { StatsService } from './stats.service'
import { Admin } from '../common/decorators/api-scope.decorator'

/** @Admin — thống kê doanh thu */
@Controller('api/stats')
@Admin()
export class StatsController {
  constructor(private statsService: StatsService) {}

  @Get()
  getStats(@Query('month') month?: string) {
    return this.statsService.getMonthlyStats(month)
  }
}
