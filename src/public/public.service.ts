import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { TIME_SLOTS, toDateString } from '../common/utils/booking.util'

function maskPhone(phone: string) {
  if (!phone || phone.length < 7) return phone
  return `${phone.slice(0, 4)}•••${phone.slice(-3)}`
}

@Injectable()
export class PublicService {
  constructor(private prisma: PrismaService) {}

  /** @Public — bảng giá cho website đặt lịch */
  async getServices() {
    const categories = await this.prisma.category.findMany({
      orderBy: { sortOrder: 'asc' },
      include: { services: { orderBy: { sortOrder: 'asc' } } },
    })
    return {
      categories: categories.map((category) => ({
        id: category.id,
        name: category.name,
        nameEn: category.nameEn,
        services: category.services.map((service) => ({
          id: service.id,
          vi: service.name,
          en: service.nameEn ?? service.name,
          price: service.price,
          image: service.image,
        })),
      })),
    }
  }

  /** @Public — khung giờ đã kín (?month=YYYY-MM hoặc ?date=YYYY-MM-DD) */
  async getAvailability(month?: string, date?: string) {
    const slots = [...TIME_SLOTS]
    const blocked: Record<string, string[]> = {}

    const markDay = (day: string, bookedTimes: string[]) => {
      blocked[day] = slots.filter((slot) => bookedTimes.includes(slot))
    }

    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const bookings = await this.prisma.booking.findMany({
        where: {
          bookingDate: date,
          status: { in: ['PENDING', 'CONFIRMED'] },
        },
        select: { bookingTime: true },
      })
      markDay(date, bookings.map((b) => b.bookingTime))
      return { date, blocked: blocked[date] ?? [] }
    }

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [year, monthNum] = month.split('-').map(Number)
      const daysInMonth = new Date(year, monthNum, 0).getDate()
      const startDate = `${month}-01`
      const endDate = toDateString(new Date(year, monthNum, 0))

      const bookings = await this.prisma.booking.findMany({
        where: {
          bookingDate: { gte: startDate, lte: endDate },
          status: { in: ['PENDING', 'CONFIRMED'] },
        },
        select: { bookingDate: true, bookingTime: true },
      })

      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${month}-${String(day).padStart(2, '0')}`
        const bookedTimes = bookings.filter((b) => b.bookingDate === dateStr).map((b) => b.bookingTime)
        if (bookedTimes.length > 0) markDay(dateStr, bookedTimes)
      }
      return { month, blocked }
    }

    throw new HttpException(
      { error: 'Thiếu tham số month (YYYY-MM) hoặc date (YYYY-MM-DD).' },
      HttpStatus.BAD_REQUEST,
    )
  }

  /** @Public — hóa đơn cho khách qua link chia sẻ (SĐT được che) */
  async getBill(token: string) {
    const booking = await this.prisma.booking.findUnique({ where: { shareToken: token } })
    if (!booking) throw new NotFoundException({ error: 'Không tìm thấy hóa đơn.' })
    return {
      ok: true,
      bill: {
        id: booking.id,
        customerName: booking.customerName,
        phone: maskPhone(booking.phone),
        services: booking.services,
        totalPrice: booking.totalPrice,
        bookingDate: booking.bookingDate,
        bookingTime: booking.bookingTime,
        status: booking.status,
        note: booking.note,
      },
    }
  }
}
