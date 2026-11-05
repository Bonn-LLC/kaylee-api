import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { hashSync } from 'bcryptjs'
import { PrismaService } from '../prisma/prisma.service'
import {
  DEFAULT_STAFF_PASSWORD,
  buildBaseUsername,
  nextUsernameCandidate,
  validateStaffInput,
} from './staff.util'

@Injectable()
export class StaffService {
  constructor(private prisma: PrismaService) {}

  private serialize(staff: any, counts?: { claimed: number; completed: number }) {
    return {
      id: staff.id,
      username: staff.username,
      name: staff.name,
      dob: staff.dob,
      phone: staff.phone,
      photoUrl: staff.photoUrl,
      isActive: staff.isActive,
      createdAt: staff.createdAt,
      ...(counts ? { claimedCount: counts.claimed, completedCount: counts.completed } : {}),
    }
  }

  /** @Admin — tạo tài khoản staff: mật khẩu mặc định, username sinh từ họ tên + năm sinh */
  async create(body: any) {
    const result = validateStaffInput(body)
    if ('error' in result) {
      throw new HttpException({ error: result.error }, HttpStatus.BAD_REQUEST)
    }
    const data = result.data

    const base = buildBaseUsername(data.name, data.dob)
    let username = base
    for (let attempt = 0; attempt < 25; attempt++) {
      const exists = await this.prisma.staff.findUnique({
        where: { username },
        select: { id: true },
      })
      if (!exists) break
      username = nextUsernameCandidate(base, attempt + 1)
    }
    if (await this.prisma.staff.findUnique({ where: { username }, select: { id: true } })) {
      throw new ConflictException({ error: 'Không sinh được tên đăng nhập. Vui lòng thử lại.' })
    }

    const staff = await this.prisma.staff.create({
      data: {
        username,
        passwordHash: hashSync(DEFAULT_STAFF_PASSWORD, 10),
        name: data.name,
        dob: data.dob,
        phone: data.phone,
        photoUrl: data.photoUrl,
      },
    })
    return { ok: true, staff: this.serialize(staff), defaultPassword: DEFAULT_STAFF_PASSWORD }
  }

  /** @Admin — danh sách staff kèm số lịch đã nhận / đã hoàn thành */
  async list() {
    const staff = await this.prisma.staff.findMany({
      orderBy: [{ isActive: 'desc' }, { id: 'asc' }],
    })
    const claimed = await this.prisma.booking.groupBy({
      by: ['staffId'],
      _count: { _all: true },
      where: { staffId: { not: null }, status: { not: 'CANCELLED' } },
    })
    const completed = await this.prisma.booking.groupBy({
      by: ['staffId'],
      _count: { _all: true },
      where: { status: 'COMPLETED', staffId: { not: null } },
    })
    const claimedMap = new Map(claimed.map((row) => [row.staffId, row._count._all]))
    const completedMap = new Map(completed.map((row) => [row.staffId, row._count._all]))
    return {
      staff: staff.map((s) =>
        this.serialize(s, {
          claimed: claimedMap.get(s.id) ?? 0,
          completed: completedMap.get(s.id) ?? 0,
        }),
      ),
    }
  }

  /** @Admin — cập nhật thông tin / khóa tài khoản / đặt lại mật khẩu mặc định */
  async update(id: number, body: any) {
    const existing = await this.prisma.staff.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy nhân viên.' })

    const data: any = {}
    if (
      body?.name !== undefined ||
      body?.dob !== undefined ||
      body?.phone !== undefined ||
      body?.photoUrl !== undefined
    ) {
      const result = validateStaffInput({
        name: body?.name ?? existing.name,
        dob: body?.dob ?? existing.dob,
        phone: body?.phone ?? existing.phone ?? '',
        photoUrl: body?.photoUrl ?? existing.photoUrl ?? '',
      })
      if ('error' in result) {
        throw new HttpException({ error: result.error }, HttpStatus.BAD_REQUEST)
      }
      Object.assign(data, {
        name: result.data.name,
        dob: result.data.dob,
        phone: result.data.phone,
        photoUrl: result.data.photoUrl,
      })
    }
    if (body?.isActive !== undefined) {
      if (typeof body.isActive !== 'boolean') {
        throw new HttpException(
          { error: 'Trạng thái hoạt động không hợp lệ.' },
          HttpStatus.BAD_REQUEST,
        )
      }
      data.isActive = body.isActive
    }
    if (body?.resetPassword === true) {
      data.passwordHash = hashSync(DEFAULT_STAFF_PASSWORD, 10)
    }

    const staff = await this.prisma.staff.update({ where: { id }, data })
    return { ok: true, staff: this.serialize(staff) }
  }

  /** @Admin — xóa tài khoản staff (lịch đã nhận giữ nguyên, chỉ mất liên kết) */
  async remove(id: number) {
    const existing = await this.prisma.staff.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy nhân viên.' })
    await this.prisma.staff.delete({ where: { id } })
    return { ok: true }
  }
}
