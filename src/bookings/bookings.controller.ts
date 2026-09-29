import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common'
import { BookingsService } from './bookings.service'
import { Admin, Public } from '../common/decorators/api-scope.decorator'
import type { AdminRequest } from '../common/guards/api-scope.guard'

/**
 * Quản lý lịch hẹn.
 * Mặc định @Admin — chỉ có POST / (tạo lịch) là @Public cho khách đặt online.
 */
@Controller('api/bookings')
@Admin()
export class BookingsController {
  constructor(private bookingsService: BookingsService) {}

  @Get()
  list(
    @Query('date') date?: string,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    return this.bookingsService.list({ date, status, q })
  }

  /**
   * @Public cho khách đặt online; khi có session admin thì tạo lịch
   * cho khách tại quầy (WALKIN, được bỏ trống SĐT, cho phép note/status).
   */
  @Public()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: AdminRequest) {
    return this.bookingsService.create(req.body, req.admin ?? null)
  }

  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest) {
    return this.bookingsService.update(id, req.body)
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.bookingsService.remove(id)
  }

  @Post(':id/share')
  share(@Param('id', ParseIntPipe) id: number) {
    return this.bookingsService.share(id)
  }
}
