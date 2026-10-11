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
import { CatalogService } from './catalog.service'
import { Admin, Staff } from '../common/decorators/api-scope.decorator'
import type { AdminRequest } from '../common/guards/api-scope.guard'

/**
 * @Admin — quản lý danh mục & dịch vụ.
 * Riêng GET / (xem danh mục) mở cho staff: staff cần danh mục để thêm lịch tại quầy.
 */
@Controller('api/catalog')
@Admin()
export class CatalogController {
  constructor(private catalogService: CatalogService) {}

  @Staff()
  @Get()
  list() {
    return this.catalogService.list()
  }

  @Post('categories')
  @HttpCode(HttpStatus.CREATED)
  createCategory(@Req() req: AdminRequest) {
    return this.catalogService.createCategory(req.body)
  }

  @Patch('categories/:id')
  updateCategory(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest) {
    return this.catalogService.updateCategory(id, req.body)
  }

  @Delete('categories/:id')
  deleteCategory(@Param('id', ParseIntPipe) id: number) {
    return this.catalogService.deleteCategory(id)
  }

  @Post('services')
  @HttpCode(HttpStatus.CREATED)
  createService(@Req() req: AdminRequest) {
    return this.catalogService.createService(req.body)
  }

  @Patch('services/:id')
  updateService(@Param('id', ParseIntPipe) id: number, @Req() req: AdminRequest) {
    return this.catalogService.updateService(id, req.body)
  }

  @Delete('services/:id')
  deleteService(@Param('id', ParseIntPipe) id: number) {
    return this.catalogService.deleteService(id)
  }
}
