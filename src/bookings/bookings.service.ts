import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'crypto'
import { PrismaService } from '../prisma/prisma.service'
import { validateBookingInput } from '../common/utils/booking.util'

export type BookingListQuery = { date?: string; status?: string; q?: string }

@Injectable()
export class BookingsService {
  constructor(private prisma: PrismaService) {}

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
      createdAt: booking.createdAt,
    }
  }

  /** @Admin — danh sách lịch + thống kê theo bộ lọc */
  async list(query: BookingListQuery) {
    const where: any = {}
    if (query.date) where.bookingDate = query.date
    if (query.status) where.status = query.status
    if (query.q) {
      where.OR = [
        { customerName: { contains: query.q, mode: 'insensitive' } },
        { phone: { contains: query.q } },
      ]
    }
    const bookings = await this.prisma.booking.findMany({
      where,
      orderBy: [{ bookingDate: 'desc' }, { bookingTime: 'desc' }, { id: 'desc' }],
    })
    const stats = {
      total: bookings.length,
      pending: bookings.filter((b) => b.status === 'PENDING').length,
      confirmed: bookings.filter((b) => b.status === 'CONFIRMED').length,
      completed: bookings.filter((b) => b.status === 'COMPLETED').length,
      cancelled: bookings.filter((b) => b.status === 'CANCELLED').length,
    }
    return { bookings: bookings.map((b) => this.serialize(b)), stats }
  }

  /**
   * @Public — khách đặt lịch online; @Admin — admin tạo lịch cho khách tại quầy.
   * admin != null khi request mang cookie session admin hợp lệ.
   */
  async create(body: any, admin: { username: string } | null) {
    const result = validateBookingInput(body)
    if ('error' in result) {
      throw new HttpException({ error: result.error }, HttpStatus.BAD_REQUEST)
    }
    const data = result.data

    // Khách online bắt buộc nhập SĐT; khách tại quầy (admin) được phép bỏ trống
    if (!admin && !data.phone) {
      throw new HttpException({ error: 'Vui lòng nhập số điện thoại.' }, HttpStatus.BAD_REQUEST)
    }

    const conflict = await this.prisma.booking.findFirst({
      where: {
        bookingDate: data.date,
        bookingTime: data.time,
        status: { in: ['PENDING', 'CONFIRMED'] },
      },
      select: { id: true },
    })
    if (conflict) {
      throw new ConflictException({ error: 'Khung giờ này vừa được đặt. Vui lòng chọn khung giờ khác.' })
    }

    let status: 'PENDING' | 'CONFIRMED' = 'PENDING'
    let note: string | null = null
    if (admin) {
      if (body?.status === 'CONFIRMED') status = 'CONFIRMED'
      if (typeof body?.note === 'string' && body.note.trim()) {
        note = body.note.trim().slice(0, 500)
      }
    }

    const booking = await this.prisma.booking.create({
      data: {
        customerName: data.name,
        phone: data.phone,
        source: admin ? 'WALKIN' : 'ONLINE',
        services: data.services,
        totalPrice: data.totalPrice,
        bookingDate: data.date,
        bookingTime: data.time,
        status,
        note,
      },
    })

    if (admin) return { ok: true, booking: this.serialize(booking) }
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

  /** @Admin — cập nhật trạng thái / ghi chú */
  async update(id: number, body: any) {
    const existing = await this.prisma.booking.findUnique({ where: { id } })
    if (!existing) throw new NotFoundException({ error: 'Không tìm thấy lịch hẹn.' })

    const data: any = {}
    if (body?.status !== undefined) {
      const allowed = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED']
      if (!allowed.includes(body.status)) {
        throw new HttpException({ error: 'Trạng thái không hợp lệ.' }, HttpStatus.BAD_REQUEST)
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
    }
    if (body?.note !== undefined) {
      if (typeof body.note !== 'string') {
        throw new HttpException({ error: 'Ghi chú không hợp lệ.' }, HttpStatus.BAD_REQUEST)
      }
      data.note = body.note.trim() ? body.note.trim().slice(0, 500) : null
    }

    const booking = await this.prisma.booking.update({ where: { id }, data })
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
}
