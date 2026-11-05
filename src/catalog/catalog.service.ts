import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import {
  isPrismaError,
  validateCategoryName,
  validatePrice,
  validateServiceName,
} from '../common/utils/catalog.util'

@Injectable()
export class CatalogService {
  constructor(private prisma: PrismaService) {}

  /** @Admin — toàn bộ danh mục kèm dịch vụ (cho trang quản lý) */
  async list() {
    const categories = await this.prisma.category.findMany({
      orderBy: { sortOrder: 'asc' },
      include: { services: { orderBy: { sortOrder: 'asc' } } },
    })
    return { categories }
  }

  /** @Admin — tạo danh mục */
  async createCategory(body: any) {
    const name = validateCategoryName(body?.name)
    if (!name)
      throw new HttpException({ error: 'Tên danh mục không hợp lệ.' }, HttpStatus.BAD_REQUEST)
    const count = await this.prisma.category.count()
    const category = await this.prisma.category.create({
      data: { name, sortOrder: count + 1 },
    })
    return { ok: true, category }
  }

  /** @Admin — đổi tên danh mục */
  async updateCategory(id: number, body: any) {
    const name = validateCategoryName(body?.name)
    if (!name)
      throw new HttpException({ error: 'Tên danh mục không hợp lệ.' }, HttpStatus.BAD_REQUEST)
    const existing = await this.prisma.category.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy danh mục.' })
    const category = await this.prisma.category.update({ where: { id }, data: { name } })
    return { ok: true, category }
  }

  /** @Admin — xóa danh mục (xóa luôn dịch vụ bên trong) */
  async deleteCategory(id: number) {
    const existing = await this.prisma.category.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy danh mục.' })
    try {
      await this.prisma.category.delete({ where: { id } })
    } catch {
      throw new HttpException(
        { error: 'Không thể xóa danh mục.' },
        HttpStatus.INTERNAL_SERVER_ERROR,
      )
    }
    return { ok: true }
  }

  /** @Admin — tạo dịch vụ */
  async createService(body: any) {
    const categoryId = Number(body?.categoryId)
    if (!Number.isInteger(categoryId)) {
      throw new HttpException({ error: 'Danh mục không hợp lệ.' }, HttpStatus.BAD_REQUEST)
    }
    const category = await this.prisma.category.findUnique({ where: { id: categoryId } })
    if (!category) throw new NotFoundException({ error: 'Không tìm thấy danh mục.' })

    const name = validateServiceName(body?.name)
    if (!name)
      throw new HttpException({ error: 'Tên dịch vụ không hợp lệ.' }, HttpStatus.BAD_REQUEST)
    const price = validatePrice(body?.price)
    if (!price) {
      throw new HttpException(
        { error: 'Giá dịch vụ không hợp lệ. Ví dụ: 400.000' },
        HttpStatus.BAD_REQUEST,
      )
    }

    const count = await this.prisma.service.count({ where: { categoryId } })
    const image =
      typeof body?.image === 'string' && body.image.trim() ? body.image.trim().slice(0, 500) : null
    const service = await this.prisma.service.create({
      data: {
        categoryId,
        name,
        price,
        image,
        sortOrder: count + 1,
      },
    })
    return { ok: true, service }
  }

  /** @Admin — cập nhật dịch vụ (từng phần) */
  async updateService(id: number, body: any) {
    const existing = await this.prisma.service.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy dịch vụ.' })

    const data: any = {}
    if (body?.categoryId !== undefined) {
      const categoryId = Number(body.categoryId)
      if (!Number.isInteger(categoryId)) {
        throw new HttpException({ error: 'Danh mục không hợp lệ.' }, HttpStatus.BAD_REQUEST)
      }
      const category = await this.prisma.category.findUnique({ where: { id: categoryId } })
      if (!category) throw new NotFoundException({ error: 'Không tìm thấy danh mục.' })
      data.categoryId = categoryId
    }
    if (body?.name !== undefined) {
      const name = validateServiceName(body.name)
      if (!name)
        throw new HttpException({ error: 'Tên dịch vụ không hợp lệ.' }, HttpStatus.BAD_REQUEST)
      data.name = name
    }
    if (body?.price !== undefined) {
      const price = validatePrice(body.price)
      if (!price) {
        throw new HttpException(
          { error: 'Giá dịch vụ không hợp lệ. Ví dụ: 400.000' },
          HttpStatus.BAD_REQUEST,
        )
      }
      data.price = price
    }
    if (body?.image !== undefined) {
      data.image =
        typeof body.image === 'string' && body.image.trim() ? body.image.trim().slice(0, 500) : null
    }

    try {
      const service = await this.prisma.service.update({ where: { id }, data })
      return { ok: true, service }
    } catch (error) {
      if (isPrismaError(error, 'P2025'))
        throw new NotFoundException({ error: 'Không tìm thấy dịch vụ.' })
      throw error
    }
  }

  /** @Admin — xóa dịch vụ */
  async deleteService(id: number) {
    const existing = await this.prisma.service.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy dịch vụ.' })
    await this.prisma.service.delete({ where: { id } })
    return { ok: true }
  }
}
