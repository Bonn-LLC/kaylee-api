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
import type { BookingListQuery } from './bookings.service'
import { Admin, Public, Staff } from '../common/decorators/api-scope.decorator'
import type { AdminRequest } from '../common/guards/api-scope.guard'

/**
 * Quản lý lịch hẹn.
 * Mặc định @Admin — chỉ POST / (tạo lịch) là @Public cho khách đặt online,
 * các endpoint nhận lịch / lịch của tôi là @Staff.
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
    @Query('staffId') staffId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('sort') sort?: string,
    @Query('service') service?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.bookingsService.list({
      date,
      status,
      q,
      staffId,
      dateFrom,
      dateTo,
      sort,
      service,
      page,
      pageSize,
    })
  }

  /** @Admin — gợi ý lọc cho trang đơn hàng */
  @Get('insights')
  insights(
    @Query('staffId') staffId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('service') service?: string,
    @Query('status') status?: string,
  ) {
    return this.bookingsService.insights({ staffId, dateFrom, dateTo, service, status })
  }

  /**
   * @Public cho khách đặt online — luôn là lịch ONLINE/PENDING, chưa gán ai,
   * không đọc session cookie (tránh lịch online bị gán nhầm khi cookie dashboard dính vào).
   */
  @Public()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: AdminRequest) {
    return this.bookingsService.create(req.body)
  }

  /**
   * @Staff/@Admin — tạo lịch tại quầy: WALKIN, tự động "Đã xác nhận",
   * staff tạo thì tự gán lịch cho mình. Route riêng, luôn yêu cầu đăng nhập.
   */
  @Staff()
  @Post('walkin')
  @HttpCode(HttpStatus.CREATED)
  createWalkin(@Req() req: AdminRequest) {
    return this.bookingsService.createWalkin(req.body, req.admin ?? null, req.staff ?? null)
  }

  /** @Staff — mọi lịch sắp tới chưa hủy để staff chọn nhận */
  @Staff()
  @Get('available')
  available(
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Req() req?: AdminRequest,
  ) {
    return this.bookingsService.available({ page, pageSize }, req!.session!.username)
  }

  /** @Staff — lịch của chính mình, phân trang */
  @Staff()
  @Get('mine')
  mine(
    @Query('status') status?: string,
    @Query('date') date?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Req() req?: AdminRequest,
  ) {
    return this.bookingsService.mine({ status, date, page, pageSize }, req!.session!.username)
  }

  /**
   * Admin: toàn quyền đổi status/note. Staff: chỉ đánh dấu hoàn thành lịch mình đã nhận.
   * Handler mở @Staff, quyền chi tiết do service kiểm theo session.
   */
  @Staff()
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest) {
    return this.bookingsService.update(id, req.body, req.session ?? null)
  }

  /**
   * @Staff/@Admin — đổi dịch vụ của đơn (khách thêm/bớt dịch vụ khi làm), tổng tiền tính lại.
   * Đơn COMPLETED/CANCELLED bị chặn; staff chỉ sửa đơn mình đã nhận.
   * Handler mở @Staff, quyền chi tiết do service kiểm theo session.
   */
  @Staff()
  @Patch(':id/services')
  updateServices(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest) {
    return this.bookingsService.updateServices(id, req.body, req.session ?? null)
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.bookingsService.remove(id)
  }

  @Post(':id/share')
  share(@Param('id', ParseIntPipe) id: number) {
    return this.bookingsService.share(id)
  }

  /** @Staff — nhận lịch (người đầu tiên chốt được) */
  @Staff()
  @Post(':id/claim')
  @HttpCode(HttpStatus.OK)
  claim(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest) {
    return this.bookingsService.claim(id, req.session!.username)
  }

  /** @Staff — trả lại lịch mình đã nhận */
  @Staff()
  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  release(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest) {
    return this.bookingsService.release(id, req.session!.username)
  }
}
