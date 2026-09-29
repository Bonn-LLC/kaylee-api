import { HttpException, HttpStatus, Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { parsePriceVnd, toDateString } from '../common/utils/booking.util'

@Injectable()
export class StatsService {
  constructor(private prisma: PrismaService) {}

  /** @Admin — thống kê doanh thu / lịch hẹn theo tháng (YYYY-MM) */
  async getMonthlyStats(month: string | undefined) {
    if (!month || !/^\d{4}-\d{2}$/.test(month)) {
      throw new HttpException(
        { error: 'Tháng không hợp lệ. Định dạng YYYY-MM.' },
        HttpStatus.BAD_REQUEST,
      )
    }

    const [year, monthNum] = month.split('-').map(Number)
    const startDate = `${month}-01`
    const endDate = toDateString(new Date(year, monthNum, 0))
    const daysInMonth = new Date(year, monthNum, 0).getDate()

    const bookings = await this.prisma.booking.findMany({
      where: { bookingDate: { gte: startDate, lte: endDate } },
      select: {
        bookingDate: true,
        status: true,
        totalPrice: true,
        services: true,
        source: true,
      },
    })

    const revenueBookings = bookings.filter((b) => b.status === 'COMPLETED')
    const revenue = revenueBookings.reduce((sum, b) => sum + b.totalPrice, 0)

    const daily: { date: string; revenue: number; bookings: number }[] = []
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${month}-${String(day).padStart(2, '0')}`
      const dayBookings = bookings.filter((b) => b.bookingDate === dateStr)
      daily.push({
        date: dateStr,
        revenue: dayBookings
          .filter((b) => b.status === 'COMPLETED')
          .reduce((sum, b) => sum + b.totalPrice, 0),
        bookings: dayBookings.filter((b) => b.status !== 'CANCELLED').length,
      })
    }

    const serviceMap = new Map<string, { count: number; revenue: number }>()
    for (const booking of revenueBookings) {
      const services = Array.isArray(booking.services) ? booking.services : []
      for (const service of services as { vi?: string; price?: string }[]) {
        const name = service?.vi ?? 'Khác'
        const entry = serviceMap.get(name) ?? { count: 0, revenue: 0 }
        entry.count += 1
        entry.revenue += parsePriceVnd(String(service?.price ?? ''))
        serviceMap.set(name, entry)
      }
    }
    const services = [...serviceMap.entries()]
      .map(([name, data]) => ({ name, ...data }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10)

    return {
      month,
      summary: {
        revenue,
        bookings: bookings.filter((b) => b.status !== 'CANCELLED').length,
        completed: revenueBookings.length,
      },
      daily,
      services,
    }
  }
}
