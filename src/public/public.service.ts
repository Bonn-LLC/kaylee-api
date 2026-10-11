import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { ScheduleService } from '../schedule/schedule.service'

function maskPhone(phone: string) {
  if (!phone || phone.length < 7) return phone
  return `${phone.slice(0, 4)}•••${phone.slice(-3)}`
}

@Injectable()
export class PublicService {
  constructor(
    private prisma: PrismaService,
    private scheduleService: ScheduleService,
  ) {}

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

  /**
   * @Public — lịch trống cho website đặt lịch (?month=YYYY-MM hoặc ?date=YYYY-MM-DD).
   * Slot sinh từ lịch làm việc của staff theo ngày; capacity = số staff làm trong slot đó.
   * Không trả tên nhân viên (thông tin nội bộ).
   */
  async getAvailability(month?: string, date?: string) {
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const day = await this.scheduleService.getDayAvailability(date)
      return {
        date,
        closed: day.closed,
        slots: day.slots.map(({ time, capacity, remaining }) => ({ time, capacity, remaining })),
      }
    }

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      return this.scheduleService.getMonthAvailability(month)
    }

    throw new HttpException(
      { error: 'Thiếu tham số month (YYYY-MM) hoặc date (YYYY-MM-DD).' },
      HttpStatus.BAD_REQUEST,
    )
  }

  /** @Public — hóa đơn cho khách qua link chia sẻ (SĐT được che) */
  async getBill(token: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { shareToken: token },
      include: { staff: { select: { name: true } } },
    })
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
        staffName: booking.staff?.name ?? null,
        note: booking.note,
      },
    }
  }
}
