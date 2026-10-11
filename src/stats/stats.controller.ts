import { BadRequestException, Controller, Get, Query, Req } from '@nestjs/common'
import { StatsService } from './stats.service'
import { Admin, Staff } from '../common/decorators/api-scope.decorator'
import { PrismaService } from '../prisma/prisma.service'
import type { AdminRequest } from '../common/guards/api-scope.guard'

/**
 * @Admin — thống kê doanh thu; @Staff riêng cho /mine — thống kê cá nhân của staff.
 */
@Controller('api/stats')
@Admin()
export class StatsController {
  constructor(
    private statsService: StatsService,
    private prisma: PrismaService,
  ) {}

  @Get()
  getStats(@Query('month') month?: string) {
    return this.statsService.getMonthlyStats(month)
  }

  /** @Staff — số đơn staff đã hoàn thành, không có doanh thu */
  @Staff()
  @Get('mine')
  async getMyStats(@Query('month') month: string | undefined, @Req() req: AdminRequest) {
    const session = req.session!
    if (session.role !== 'staff') {
      throw new BadRequestException({ error: 'Endpoint chỉ dành cho tài khoản staff.' })
    }
    const staff = await this.prisma.staff.findUnique({
      where: { username: session.username },
      select: { id: true, isActive: true },
    })
    if (!staff || !staff.isActive) {
      throw new BadRequestException({ error: 'Tài khoản staff không khả dụng.' })
    }
    return this.statsService.getMyStats(month, staff.id)
  }
}
