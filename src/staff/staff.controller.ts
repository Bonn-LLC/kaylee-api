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
  Req,
} from '@nestjs/common'
import { StaffService } from './staff.service'
import type { AdminRequest } from '../common/guards/api-scope.guard'

/**
 * Quản lý tài khoản staff — mặc định chỉ admin (không có @Staff):
 * tạo/sửa/khóa/xóa tài khoản, đặt lại mật khẩu mặc định.
 */
@Controller('api/staff')
export class StaffController {
  constructor(private staffService: StaffService) {}

  @Get()
  list() {
    return this.staffService.list()
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@Req() req: AdminRequest) {
    return this.staffService.create(req.body)
  }

  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest) {
    return this.staffService.update(id, req.body)
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.staffService.remove(id)
  }
}
