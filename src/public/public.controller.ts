import { Controller, Get, Param, Query } from '@nestjs/common'
import { PublicService } from './public.service'
import { Public } from '../common/decorators/api-scope.decorator'

/**
 * API công khai cho website đặt lịch của khách.
 * Toàn bộ controller là @Public — không yêu cầu đăng nhập admin.
 */
@Controller('api')
@Public()
export class PublicController {
  constructor(private publicService: PublicService) {}

  /** Bảng giá dịch vụ */
  @Get('services')
  getServices() {
    return this.publicService.getServices()
  }

  /** Khung giờ đã kín: ?month=YYYY-MM hoặc ?date=YYYY-MM-DD */
  @Get('availability')
  getAvailability(@Query('month') month?: string, @Query('date') date?: string) {
    return this.publicService.getAvailability(month, date)
  }

  /** Hóa đơn cho khách qua link chia sẻ */
  @Get('bill/:token')
  getBill(@Param('token') token: string) {
    return this.publicService.getBill(token)
  }
}
