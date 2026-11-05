import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'crypto'
import { PrismaService } from '../prisma/prisma.service'
import {
  parsePriceVnd,
  parseServicesList,
  todayDateString,
  validateBookingInput,
} from '../common/utils/booking.util'
import { ScheduleService } from '../schedule/schedule.service'
import type { SessionInfo } from '../auth/auth.service'

const STAFF_SELECT = { select: { id: true, name: true, photoUrl: true } }
const BOOKING_INCLUDE = { staff: STAFF_SELECT }

export type BookingListQuery = {
  date?: string
  status?: string
  q?: string
  staffId?: string
  dateFrom?: string
  dateTo?: string
  sort?: string
  service?: string
  page?: string
  pageSize?: string
}

const STATUS_VALUES = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED']

@Injectable()
export class BookingsService {
  constructor(
    private prisma: PrismaService,
    private scheduleService: ScheduleService,
  ) {}

  /**
   * Slot ngày đó phải tồn tại trong lịch làm việc (theo lịch tuần/chỉnh riêng) và còn chỗ.
   * Capacity của slot = số staff làm trong khung giờ đó; PENDING cũng tính là đang giữ chỗ.
   * Không bọc transaction: cửa sổ race rất hẹp với quy mô salon, khớp mức an toàn của code cũ.
   */
  private async assertSlotAvailable(date: string, time: string) {
    const day = await this.scheduleService.getDayAvailability(date)
    if (day.closed) {
      throw new ConflictException({
        error: 'Ngày này salon không nhận lịch. Vui lòng chọn ngày khác.',
      })
    }
    const slot = day.slots.find((s) => s.time === time)
    if (!slot) {
      throw new ConflictException({
        error: 'Khung giờ này không nhận đặt. Vui lòng chọn khung giờ khác.',
      })
    }
    if (slot.remaining <= 0) {
      throw new ConflictException({
        error: 'Khung giờ này đã hết chỗ. Vui lòng chọn khung giờ khác.',
      })
    }
  }

  /** Chuẩn hóa JSON booking trả về cho admin (khớp với API Next.js cũ) */
  private serialize(booking: any) {
    return {
      id: booking.id,
      customerName: booking.customerName,
      phone: booking.phone,
      source: booking.source,
      services: booking.services,
      totalPrice: booking.totalPrice,
      bookingDate: booking.bookingDate,
      bookingTime: booking.bookingTime,
      status: booking.status,
      note: booking.note,
      cancelReason: booking.cancelReason,
      staff: booking.staff ?? null,
      claimedAt: booking.claimedAt,
      completedAt: booking.completedAt,
      createdAt: booking.createdAt,
    }
  }

  /** Dựng where dùng chung cho list + insights */
  private buildWhere(query: BookingListQuery) {
    const where: any = {}
    if (query.date) where.bookingDate = query.date
    if (query.dateFrom || query.dateTo) {
      where.bookingDate = {
        ...(where.bookingDate ?? {}),
        ...(query.dateFrom ? { gte: query.dateFrom } : {}),
        ...(query.dateTo ? { lte: query.dateTo } : {}),
      }
    }
    if (query.status && STATUS_VALUES.includes(query.status)) where.status = query.status
    if (query.staffId && /^\d+$/.test(query.staffId)) where.staffId = Number(query.staffId)
    if (query.q) {
      where.OR = [
        { customerName: { contains: query.q, mode: 'insensitive' } },
        { phone: { contains: query.q } },
      ]
    }
    // Lọc theo tên dịch vụ trong snapshot JSON (cả dịch vụ custom đều khớp)
    if (query.service) {
      where.services = { path: '$[*].vi', string_contains: query.service }
    }
    return where
  }

  private buildOrderBy(query: BookingListQuery) {
    if (query.sort === 'price_desc')
      return [{ totalPrice: 'desc' as const }, { id: 'desc' as const }]
    if (query.sort === 'price_asc') return [{ totalPrice: 'asc' as const }, { id: 'desc' as const }]
    if (query.sort === 'newest')
      return [
        { bookingDate: 'desc' as const },
        { bookingTime: 'desc' as const },
        { id: 'desc' as const },
      ]
    // Mặc định: ngày hẹn + giờ sớm nhất lên đầu (lịch sắp diễn ra trước)
    return [
      { bookingDate: 'asc' as const },
      { bookingTime: 'asc' as const },
      { id: 'asc' as const },
    ]
  }

  /** Thống kê theo bộ lọc: giữ nguyên shape cũ (total/pending/confirmed/...) cho dashboard */
  private async buildStats(where: any) {
    const grouped = await this.prisma.booking.groupBy({
      by: ['status'],
      _count: { _all: true },
      where,
    })
    const countBy = new Map(grouped.map((row) => [row.status, row._count._all]))
    const total = grouped.reduce((sum, row) => sum + row._count._all, 0)
    // "Lịch hôm nay" tính tuyệt đối theo ngày hiện tại, không theo bộ lọc
    const today = await this.prisma.booking.count({
      where: { bookingDate: todayDateString(), status: { not: 'CANCELLED' } },
    })
    return {
      total,
      today,
      pending: countBy.get('PENDING') ?? 0,
      confirmed: countBy.get('CONFIRMED') ?? 0,
      completed: countBy.get('COMPLETED') ?? 0,
      cancelled: countBy.get('CANCELLED') ?? 0,
    }
  }

  /** @Admin — danh sách lịch + thống kê theo bộ lọc; hỗ trợ phân trang khi có page */
  async list(query: BookingListQuery) {
    const where = this.buildWhere(query)
    const orderBy = this.buildOrderBy(query)
    const stats = await this.buildStats(where)

    const page = /^\d+$/.test(query.page ?? '') ? Math.max(1, Number(query.page)) : null
    const pageSize = Math.min(
      100,
      Math.max(1, /^\d+$/.test(query.pageSize ?? '') ? Number(query.pageSize) : 20),
    )

    const bookings = await this.prisma.booking.findMany({
      where,
      orderBy,
      include: BOOKING_INCLUDE,
      ...(page ? { skip: (page - 1) * pageSize, take: pageSize } : {}),
    })

    if (!page) return { bookings: bookings.map((b) => this.serialize(b)), stats }
    return {
      bookings: bookings.map((b) => this.serialize(b)),
      stats,
      total: stats.total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(stats.total / pageSize)),
    }
  }

  /**
   * @Public — khách đặt lịch online. Tuyệt đối KHÔNG đọc session cookie ở đây:
   * cookie của dashboard có thể "dính" vào request từ trang public (dev cùng
   * localhost, hoặc staff vừa đăng nhập rồi vào trang khách), khiến lịch online
   * bị gán nhầm cho staff. Lịch online luôn là PENDING/ONLINE, chưa gán ai.
   */
  async create(body: any) {
    const result = validateBookingInput(body)
    if ('error' in result) {
      throw new HttpException({ error: result.error }, HttpStatus.BAD_REQUEST)
    }
    const data = result.data

    if (!data.phone) {
      throw new HttpException({ error: 'Vui lòng nhập số điện thoại.' }, HttpStatus.BAD_REQUEST)
    }

    // Slot phải nằm trong lịch làm việc của ngày đó và còn chỗ (capacity = số staff làm)
    await this.assertSlotAvailable(data.date, data.time)

    const booking = await this.prisma.booking.create({
      data: {
        customerName: data.name,
        phone: data.phone,
        source: 'ONLINE',
        services: data.services,
        totalPrice: data.totalPrice,
        bookingDate: data.date,
        bookingTime: data.time,
        status: 'PENDING',
      },
    })

    // Khách online chỉ nhận lại thông tin tối thiểu (không lộ chi tiết nội bộ)
    return {
      ok: true,
      booking: {
        id: booking.id,
        bookingDate: booking.bookingDate,
        bookingTime: booking.bookingTime,
        totalPrice: booking.totalPrice,
      },
    }
  }

  /**
   * @Admin/@Staff — admin hoặc staff tạo lịch cho khách tại quầy:
   * WALKIN, luôn tự động "Đã xác nhận"; staff tạo thì tự gán lịch cho mình.
   * Endpoint riêng để không bao giờ nhận nhầm session cookie từ trang public.
   */
  async createWalkin(
    body: any,
    admin: { username: string } | null,
    staffSession: { username: string } | null,
  ) {
    const result = validateBookingInput(body)
    if ('error' in result) {
      throw new HttpException({ error: result.error }, HttpStatus.BAD_REQUEST)
    }
    const data = result.data

    if (!data.phone) {
      throw new HttpException({ error: 'Vui lòng nhập số điện thoại.' }, HttpStatus.BAD_REQUEST)
    }

    let staffId: number | null = null
    if (staffSession) {
      const staff = await this.prisma.staff.findUnique({
        where: { username: staffSession.username },
      })
      if (!staff || !staff.isActive) {
        throw new ForbiddenException({ error: 'Tài khoản staff không khả dụng.' })
      }
      staffId = staff.id
    }

    // Walk-in cũng trừ chung chỗ của slot (capacity = số staff làm trong khung giờ đó)
    await this.assertSlotAvailable(data.date, data.time)

    let note: string | null = null
    if (typeof body?.note === 'string' && body.note.trim()) {
      note = body.note.trim().slice(0, 500)
    }

    const booking = await this.prisma.booking.create({
      data: {
        customerName: data.name,
        phone: data.phone,
        source: 'WALKIN',
        services: data.services,
        totalPrice: data.totalPrice,
        bookingDate: data.date,
        bookingTime: data.time,
        status: 'CONFIRMED',
        note,
        ...(staffId ? { staffId, claimedAt: new Date() } : {}),
      },
      include: BOOKING_INCLUDE,
    })

    return { ok: true, booking: this.serialize(booking) }
  }

  /**
   * Admin: toàn quyền đổi status/note như cũ.
   * Staff: chỉ được ĐÁNH DẤU HOÀN THÀNH lịch mình đã nhận (status → COMPLETED).
   */
  async update(id: number, body: any, session: SessionInfo | null) {
    const existing = await this.prisma.booking.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy lịch hẹn.' })

    if (session?.role === 'staff') {
      if (existing.staffId === null) {
        throw new ForbiddenException({ error: 'Bạn chưa nhận lịch này.' })
      }
      const me = await this.prisma.staff.findUnique({
        where: { username: session.username },
        select: { id: true },
      })
      if (!me || existing.staffId !== me.id) {
        throw new ForbiddenException({ error: 'Lịch này không phải của bạn.' })
      }
      if (body?.status !== 'COMPLETED') {
        throw new ForbiddenException({ error: 'Staff chỉ được đánh dấu hoàn thành lịch của mình.' })
      }
      if (existing.status !== 'CONFIRMED') {
        throw new ConflictException({
          error: 'Lịch này chưa được admin xác nhận — không thể đánh dấu hoàn thành.',
        })
      }
      const booking = await this.prisma.booking.update({
        where: { id },
        data: { status: 'COMPLETED', completedAt: new Date() },
        include: BOOKING_INCLUDE,
      })
      return { ok: true, booking: this.serialize(booking) }
    }

    const data: any = {}
    if (body?.status !== undefined) {
      if (!STATUS_VALUES.includes(body.status)) {
        throw new HttpException({ error: 'Trạng thái không hợp lệ.' }, HttpStatus.BAD_REQUEST)
      }
      // Chỉ lịch đã xác nhận mới được hoàn thành — chặn luôn đường PENDING → COMPLETED
      if (body.status === 'COMPLETED' && existing.status !== 'CONFIRMED') {
        throw new HttpException(
          {
            error:
              'Lịch chưa được xác nhận — không thể đánh dấu hoàn thành. Vui lòng xác nhận lịch trước.',
          },
          HttpStatus.BAD_REQUEST,
        )
      }
      // Đơn phải được giao cho nhân viên rồi mới được hoàn thành
      if (body.status === 'COMPLETED' && existing.staffId === null) {
        throw new HttpException(
          {
            error:
              'Đơn chưa được giao cho nhân viên nào — hãy gán nhân viên phụ trách trước khi hoàn thành.',
          },
          HttpStatus.BAD_REQUEST,
        )
      }
      if (body.status === 'CANCELLED' && existing.status !== 'CANCELLED') {
        const cancelReason =
          typeof body?.cancelReason === 'string' ? body.cancelReason.trim().slice(0, 500) : ''
        if (!cancelReason) {
          throw new HttpException(
            { error: 'Vui lòng nhập lý do hủy lịch.' },
            HttpStatus.BAD_REQUEST,
          )
        }
        data.cancelReason = cancelReason
      }
      data.status = body.status
      // Đánh dấu / gỡ thời điểm hoàn thành để thống kê per-staff chính xác
      data.completedAt = body.status === 'COMPLETED' ? (existing.completedAt ?? new Date()) : null
    }
    if (body?.note !== undefined) {
      if (typeof body.note !== 'string') {
        throw new HttpException({ error: 'Ghi chú không hợp lệ.' }, HttpStatus.BAD_REQUEST)
      }
      data.note = body.note.trim() ? body.note.trim().slice(0, 500) : null
    }
    // Admin gán / đổi / gỡ nhân viên phụ trách (nhánh staff đã return ở trên)
    if (body?.staffId !== undefined) {
      if (body.staffId === null) {
        data.staffId = null
        data.claimedAt = null
      } else {
        const staffId = Number(body.staffId)
        if (!Number.isInteger(staffId)) {
          throw new HttpException({ error: 'Nhân viên không hợp lệ.' }, HttpStatus.BAD_REQUEST)
        }
        const staff = await this.prisma.staff.findUnique({
          where: { id: staffId },
          select: { isActive: true },
        })
        if (!staff || !staff.isActive) {
          throw new HttpException(
            { error: 'Nhân viên không tồn tại hoặc đã bị khóa.' },
            HttpStatus.BAD_REQUEST,
          )
        }
        if (existing.staffId !== staffId) data.claimedAt = new Date()
        data.staffId = staffId
      }
    }

    const booking = await this.prisma.booking.update({
      where: { id },
      data,
      include: BOOKING_INCLUDE,
    })
    return { ok: true, booking: this.serialize(booking) }
  }

  /**
   * @Staff/@Admin — đổi dịch vụ của đơn: khách thường thêm/bớt dịch vụ trong quá trình làm.
   * Tổng tiền tính lại theo giá mới. Đơn COMPLETED/CANCELLED khóa không sửa được.
   * Staff chỉ sửa đơn mình đã nhận và chỉ khi đơn đã được admin xác nhận (khớp luồng nhận lịch).
   */
  async updateServices(id: number, body: any, session: SessionInfo | null) {
    const existing = await this.prisma.booking.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy lịch hẹn.' })

    // Khóa trạng thái kiểm TRƯỚC quyền: đơn COMPLETED/CANCELLED thì ai cũng không sửa được
    if (existing.status === 'COMPLETED') {
      throw new HttpException(
        { error: 'Đơn đã hoàn thành — không thể đổi dịch vụ.' },
        HttpStatus.BAD_REQUEST,
      )
    }
    if (existing.status === 'CANCELLED') {
      throw new HttpException(
        { error: 'Đơn đã bị hủy — không thể đổi dịch vụ.' },
        HttpStatus.BAD_REQUEST,
      )
    }

    if (session?.role === 'staff') {
      if (existing.staffId === null) {
        throw new ForbiddenException({ error: 'Bạn chưa nhận lịch này.' })
      }
      const me = await this.prisma.staff.findUnique({
        where: { username: session.username },
        select: { id: true },
      })
      if (!me || existing.staffId !== me.id) {
        throw new ForbiddenException({ error: 'Lịch này không phải của bạn.' })
      }
      if (existing.status !== 'CONFIRMED') {
        throw new ConflictException({
          error: 'Lịch này chưa được admin xác nhận — không thể đổi dịch vụ.',
        })
      }
    }

    const parsed = parseServicesList(body?.services)
    if ('error' in parsed) {
      throw new HttpException({ error: parsed.error }, HttpStatus.BAD_REQUEST)
    }

    const booking = await this.prisma.booking.update({
      where: { id },
      data: { services: parsed.services, totalPrice: parsed.totalPrice },
      include: BOOKING_INCLUDE,
    })
    return { ok: true, booking: this.serialize(booking) }
  }

  /** @Admin — xóa lịch hẹn */
  async remove(id: number) {
    const existing = await this.prisma.booking.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy lịch hẹn.' })
    await this.prisma.booking.delete({ where: { id } })
    return { ok: true }
  }

  /** @Admin — sinh link hóa đơn chia sẻ cho khách */
  async share(id: number) {
    const booking = await this.prisma.booking.findUnique({ where: { id } })
    if (!booking) throw new NotFoundException({ error: 'Không tìm thấy lịch hẹn.' })

    let shareToken = booking.shareToken
    if (!shareToken) {
      shareToken = randomUUID()
      await this.prisma.booking.update({ where: { id }, data: { shareToken } })
    }
    const baseUrl = (process.env.BILL_BASE_URL ?? '').replace(/\/$/, '')
    return { ok: true, shareToken, shareUrl: `${baseUrl}/bill/${shareToken}` }
  }

  // ===================== Staff =====================

  private async requireActiveStaff(username: string) {
    const staff = await this.prisma.staff.findUnique({ where: { username } })
    if (!staff || !staff.isActive) {
      throw new ForbiddenException({ error: 'Tài khoản staff không khả dụng.' })
    }
    return staff
  }

  /**
   * @Staff — lịch sắp tới để staff chọn nhận: CHỈ gồm lịch admin đã xác nhận
   * (CONFIRMED, chưa ai nhận hoặc người khác nhận) — lịch online PENDING phải
   * chờ admin xác nhận trước, staff không thấy và không nhận được.
   */
  async available(query: { page?: string; pageSize?: string }, staffUsername: string) {
    const me = await this.requireActiveStaff(staffUsername)
    const today = todayDateString()
    // NOT (staffId = me.id) sẽ loại cả dòng staffId NULL (SQL 3 giá trị) —
    // nên phải liệt kê tường minh: chưa ai nhận HOẶC người khác nhận
    const where: any = {
      bookingDate: { gte: today },
      status: 'CONFIRMED',
      OR: [{ staffId: null }, { staffId: { not: me.id } }],
    }
    const page = /^\d+$/.test(query.page ?? '') ? Math.max(1, Number(query.page)) : 1
    const pageSize = Math.min(
      100,
      Math.max(1, /^\d+$/.test(query.pageSize ?? '') ? Number(query.pageSize) : 50),
    )
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({
        where,
        orderBy: [{ bookingDate: 'asc' }, { bookingTime: 'asc' }, { id: 'asc' }],
        include: BOOKING_INCLUDE,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.booking.count({ where }),
    ])
    return {
      bookings: rows.map((b) => this.serialize(b)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  }

  /** @Staff — nhận lịch: người đầu tiên chốt được, lịch đã có người nhận thì 409 */
  async claim(id: number, staffUsername: string) {
    const me = await this.requireActiveStaff(staffUsername)
    const booking = await this.prisma.booking.findUnique({ where: { id } })
    if (!booking) throw new NotFoundException({ error: 'Không tìm thấy lịch hẹn.' })
    if (booking.status === 'PENDING') {
      throw new HttpException(
        { error: 'Lịch này chưa được admin xác nhận.' },
        HttpStatus.BAD_REQUEST,
      )
    }
    if (booking.status === 'CANCELLED') {
      throw new HttpException({ error: 'Lịch này đã bị hủy.' }, HttpStatus.BAD_REQUEST)
    }
    if (booking.status === 'COMPLETED') {
      throw new HttpException({ error: 'Lịch này đã hoàn thành.' }, HttpStatus.BAD_REQUEST)
    }
    if (booking.staffId && booking.staffId !== me.id) {
      throw new ConflictException({ error: 'Lịch này đã có người khác nhận.' })
    }
    if (booking.staffId === me.id) {
      return { ok: true, booking: this.serialize(booking) } // nhận lại chính mình — idempotent
    }
    const updated = await this.prisma.booking.update({
      where: { id },
      data: { staffId: me.id, claimedAt: new Date() },
      include: BOOKING_INCLUDE,
    })
    return { ok: true, booking: this.serialize(updated) }
  }

  /** @Staff — trả lại lịch mình đã nhận (khi chưa hoàn thành) */
  async release(id: number, staffUsername: string) {
    const me = await this.requireActiveStaff(staffUsername)
    const booking = await this.prisma.booking.findUnique({ where: { id } })
    if (!booking) throw new NotFoundException({ error: 'Không tìm thấy lịch hẹn.' })
    if (booking.staffId !== me.id) {
      throw new ForbiddenException({ error: 'Lịch này không phải của bạn.' })
    }
    if (booking.status === 'COMPLETED') {
      throw new HttpException(
        { error: 'Lịch đã hoàn thành, không thể trả.' },
        HttpStatus.BAD_REQUEST,
      )
    }
    const updated = await this.prisma.booking.update({
      where: { id },
      data: { staffId: null, claimedAt: null },
      include: BOOKING_INCLUDE,
    })
    return { ok: true, booking: this.serialize(updated) }
  }

  /** @Staff — lịch của chính mình, phân trang; status = 'upcoming' → PENDING/CONFIRMED, giá trị khác/không gửi → mọi trạng thái; date = đúng ngày hẹn */
  async mine(
    query: { status?: string; date?: string; page?: string; pageSize?: string },
    staffUsername: string,
  ) {
    const me = await this.requireActiveStaff(staffUsername)
    const where: any = { staffId: me.id }
    if (query.status === 'upcoming') where.status = { in: ['PENDING', 'CONFIRMED'] }
    else if (query.status && STATUS_VALUES.includes(query.status)) where.status = query.status
    if (/^\d{4}-\d{2}-\d{2}$/.test(query.date ?? '')) where.bookingDate = query.date
    const page = /^\d+$/.test(query.page ?? '') ? Math.max(1, Number(query.page)) : 1
    const pageSize = Math.min(
      100,
      Math.max(1, /^\d+$/.test(query.pageSize ?? '') ? Number(query.pageSize) : 10),
    )
    const orderBy =
      where.status === 'COMPLETED'
        ? [{ completedAt: 'desc' as const }, { id: 'desc' as const }]
        : [{ bookingDate: 'asc' as const }, { bookingTime: 'asc' as const }, { id: 'asc' as const }]
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({
        where,
        orderBy,
        include: BOOKING_INCLUDE,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.booking.count({ where }),
    ])
    return {
      bookings: rows.map((b) => this.serialize(b)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }
  }

  /** @Admin — gợi ý lọc: dịch vụ được dùng nhiều nhất + khoảng giá theo bộ lọc hiện tại */
  async insights(query: BookingListQuery) {
    const where = this.buildWhere({ ...query, page: undefined, pageSize: undefined })
    const bookings = await this.prisma.booking.findMany({
      where: { ...where, status: { not: 'CANCELLED' } },
      select: { services: true, totalPrice: true },
    })
    const serviceMap = new Map<string, { count: number; revenue: number }>()
    for (const booking of bookings) {
      const services = Array.isArray(booking.services) ? booking.services : []
      for (const service of services as { vi?: string; price?: string }[]) {
        const name = service?.vi ?? 'Khác'
        const entry = serviceMap.get(name) ?? { count: 0, revenue: 0 }
        entry.count += 1
        entry.revenue += parsePriceVnd(String(service?.price ?? ''))
        serviceMap.set(name, entry)
      }
    }
    const topServices = [...serviceMap.entries()]
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
      .slice(0, 10)
    const prices = bookings.map((b) => b.totalPrice)
    return {
      totalBookings: bookings.length,
      priceRange: prices.length ? { min: Math.min(...prices), max: Math.max(...prices) } : null,
      topServices,
    }
  }
}
