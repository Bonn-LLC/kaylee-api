import { HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import {
  isValidDateString,
  isValidTimeString,
  nowTimeString,
  todayDateString,
} from '../common/utils/booking.util'
import {
  buildSlots,
  isStartBeforeEnd,
  minutesToTime,
  timeToMinutes,
  ShiftInterval,
  weekdayOf,
} from './schedule.util'

const ACTIVE_STATUSES = ['PENDING', 'CONFIRMED'] as const

export type SlotAvailability = { time: string; capacity: number; booked: number; remaining: number }
export type RosterShift = { staffId: number; staffName: string; startTime: string; endTime: string }

export type DayAvailability = {
  closed: boolean
  slotMinutes: number
  slots: SlotAvailability[]
  shifts: RosterShift[]
}

type ScheduleContext = {
  slotMinutes: number
  breakTimes: string[]
  daySchedules: Map<
    string,
    { isClosed: boolean; slotMinutes: number | null; blockedTimes: string[] }
  >
  staff: { id: number; name: string }[]
  overridesByDate: Map<string, Map<number, ShiftInterval[]>>
  dayOffsByDate: Map<string, Set<number>>
  templatesByWeekday: Map<number, Map<number, ShiftInterval[]>>
  bookingsByDate: Map<string, Map<string, number>>
}

const SLOT_MINUTES_MIN = 15
const SLOT_MINUTES_MAX = 240

function parseSlotMinutes(value: unknown, fieldLabel: string) {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < SLOT_MINUTES_MIN ||
    value > SLOT_MINUTES_MAX
  ) {
    throw new HttpException(
      { error: `${fieldLabel} phải từ ${SLOT_MINUTES_MIN} đến ${SLOT_MINUTES_MAX} phút.` },
      HttpStatus.BAD_REQUEST,
    )
  }
  return value
}

function parseTime(value: unknown, fieldLabel: string) {
  if (!isValidTimeString(value)) {
    throw new HttpException(
      { error: `${fieldLabel} không hợp lệ (định dạng HH:MM).` },
      HttpStatus.BAD_REQUEST,
    )
  }
  return value as string
}

function parseDate(value: unknown) {
  if (!isValidDateString(value)) {
    throw new HttpException(
      { error: 'Ngày không hợp lệ (định dạng YYYY-MM-DD).' },
      HttpStatus.BAD_REQUEST,
    )
  }
  return value as string
}

function parseBreakTimes(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const parsed: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(item)) {
      throw new HttpException(
        { error: 'Khoảng nghỉ không hợp lệ (định dạng HH:MM-HH:MM).' },
        HttpStatus.BAD_REQUEST,
      )
    }
    const [start, end] = item.split('-')
    if (!isStartBeforeEnd(start, end)) {
      throw new HttpException(
        { error: 'Giờ kết thúc nghỉ phải sau giờ bắt đầu.' },
        HttpStatus.BAD_REQUEST,
      )
    }
    parsed.push(item)
  }
  return [...new Set(parsed)].sort()
}

@Injectable()
export class ScheduleService {
  constructor(private prisma: PrismaService) {}

  /** Bước slot mặc định của salon (singleton, tự tạo nếu chưa có) */
  async getSetting() {
    const existing = await this.prisma.salonSetting.findUnique({ where: { id: 1 } })
    if (existing) return existing
    return this.prisma.salonSetting.create({ data: { id: 1, slotMinutes: 60 } })
  }

  // ===================== Đọc lịch (dùng chung public + admin) =====================

  /**
   * Lịch effective một ngày: ca từng nhân viên + slot khả dụng (capacity/booked/remaining).
   * Ca của staff ngày đó: StaffShift (chỉnh riêng) > StaffDayOff (nghỉ) > lịch tuần mặc định.
   */
  async getDayAvailability(date: string): Promise<DayAvailability> {
    const context = await this.loadContext(date, date)
    return this.computeDay(date, context)
  }

  /** Bản đồ cả tháng: ngày → { closed, remaining, slots[] }. Bỏ qua ngày đã qua. */
  async getMonthAvailability(month: string) {
    if (!/^\d{4}-\d{2}$/.test(month)) {
      throw new HttpException({ error: 'Tháng không hợp lệ.' }, HttpStatus.BAD_REQUEST)
    }
    const [year, monthNum] = month.split('-').map(Number)
    if (monthNum < 1 || monthNum > 12) {
      throw new HttpException({ error: 'Tháng không hợp lệ.' }, HttpStatus.BAD_REQUEST)
    }
    const daysInMonth = new Date(year, monthNum, 0).getDate()
    const startDate = `${month}-01`
    const endDate = `${month}-${String(daysInMonth).padStart(2, '0')}`
    const today = todayDateString()

    const context = await this.loadContext(startDate, endDate)
    const days: Record<
      string,
      {
        closed: boolean
        remaining: number
        slots: { time: string; capacity: number; remaining: number }[]
      }
    > = {}
    for (let day = 1; day <= daysInMonth; day++) {
      const date = `${month}-${String(day).padStart(2, '0')}`
      if (date < today) continue
      const result = this.computeDay(date, context)
      days[date] = {
        closed: result.closed,
        remaining: result.slots.reduce((sum, slot) => sum + slot.remaining, 0),
        slots: result.slots.map(({ time, capacity, remaining }) => ({ time, capacity, remaining })),
      }
    }
    return { month, days }
  }

  /** Roster hôm nay cho staff dashboard: ai làm, giờ mấy */
  async getTodayRoster(meUsername: string | null) {
    const date = todayDateString()
    const context = await this.loadContext(date, date)
    const { closed, shifts } = this.computeDay(date, context)
    let meStaffId: number | null = null
    if (meUsername) {
      const me = await this.prisma.staff.findUnique({
        where: { username: meUsername },
        select: { id: true },
      })
      meStaffId = me?.id ?? null
    }
    return {
      date,
      closed,
      shifts: shifts.map((shift) => ({ ...shift, isMe: shift.staffId === meStaffId })),
    }
  }

  /** Nạp 1 lần toàn bộ dữ liệu cần thiết để tính lịch trong khoảng [start, end] */
  private async loadContext(start: string, end: string): Promise<ScheduleContext> {
    const [setting, staffRows, daySchedules, shiftRows, dayOffRows, templateRows, bookings] =
      await Promise.all([
        this.getSetting(),
        this.prisma.staff.findMany({
          where: { isActive: true },
          select: { id: true, name: true },
          orderBy: { id: 'asc' },
        }),
        this.prisma.daySchedule.findMany({ where: { date: { gte: start, lte: end } } }),
        this.prisma.staffShift.findMany({ where: { date: { gte: start, lte: end } } }),
        this.prisma.staffDayOff.findMany({ where: { date: { gte: start, lte: end } } }),
        this.prisma.staffShiftTemplate.findMany(),
        this.prisma.booking.findMany({
          where: { bookingDate: { gte: start, lte: end }, status: { in: [...ACTIVE_STATUSES] } },
          select: { bookingDate: true, bookingTime: true },
        }),
      ])

    const dayScheduleMap = new Map(
      daySchedules.map((d) => [
        d.date,
        { isClosed: d.isClosed, slotMinutes: d.slotMinutes, blockedTimes: d.blockedTimes },
      ]),
    )
    const overridesByDate = new Map<string, Map<number, ShiftInterval[]>>()
    for (const row of shiftRows) {
      let byStaff = overridesByDate.get(row.date)
      if (!byStaff) {
        byStaff = new Map()
        overridesByDate.set(row.date, byStaff)
      }
      const intervals = byStaff.get(row.staffId) ?? []
      intervals.push({ startTime: row.startTime, endTime: row.endTime })
      byStaff.set(row.staffId, intervals)
    }
    const dayOffsByDate = new Map<string, Set<number>>()
    for (const row of dayOffRows) {
      const set = dayOffsByDate.get(row.date) ?? new Set<number>()
      set.add(row.staffId)
      dayOffsByDate.set(row.date, set)
    }
    const templatesByWeekday = new Map<number, Map<number, ShiftInterval[]>>()
    for (const row of templateRows) {
      let byStaff = templatesByWeekday.get(row.weekday)
      if (!byStaff) {
        byStaff = new Map()
        templatesByWeekday.set(row.weekday, byStaff)
      }
      const intervals = byStaff.get(row.staffId) ?? []
      intervals.push({ startTime: row.startTime, endTime: row.endTime })
      byStaff.set(row.staffId, intervals)
    }
    const bookingsByDate = new Map<string, Map<string, number>>()
    for (const booking of bookings) {
      let byTime = bookingsByDate.get(booking.bookingDate)
      if (!byTime) {
        byTime = new Map()
        bookingsByDate.set(booking.bookingDate, byTime)
      }
      byTime.set(booking.bookingTime, (byTime.get(booking.bookingTime) ?? 0) + 1)
    }

    return {
      slotMinutes: setting.slotMinutes,
      breakTimes: setting.breakTimes ?? [],
      daySchedules: dayScheduleMap,
      staff: staffRows,
      overridesByDate,
      dayOffsByDate,
      templatesByWeekday,
      bookingsByDate,
    }
  }

  private computeDay(date: string, context: ScheduleContext): DayAvailability {
    const daySchedule = context.daySchedules.get(date)
    const slotMinutes = daySchedule?.slotMinutes ?? context.slotMinutes
    if (daySchedule?.isClosed) return { closed: true, slotMinutes, slots: [], shifts: [] }

    const weekday = weekdayOf(date)
    const overrides = context.overridesByDate.get(date)
    const dayOffs = context.dayOffsByDate.get(date)
    const templates = context.templatesByWeekday.get(weekday)

    const shifts = context.staff
      .map((staff) => {
        const intervals =
          overrides?.get(staff.id) ??
          (dayOffs?.has(staff.id) ? [] : (templates?.get(staff.id) ?? []))
        return intervals.map((interval) => ({
          staffId: staff.id,
          staffName: staff.name,
          ...interval,
        }))
      })
      .flat()
      .sort(
        (a, b) => a.startTime.localeCompare(b.startTime) || a.staffName.localeCompare(b.staffName),
      )

    const blocked = new Set(daySchedule?.blockedTimes ?? [])
    // Khoảng nghỉ cố định: slot bị loại nếu giao với bất kỳ khoảng nào (VD nghỉ trưa 12:00-14:00 chặn cả slot 12:00 và 13:00)
    const breakRanges = context.breakTimes.map((range) => range.split('-') as [string, string])
    const nowTime = date === todayDateString() ? nowTimeString() : null
    const bookedByTime = context.bookingsByDate.get(date)

    const slots: SlotAvailability[] = buildSlots(shifts, slotMinutes)
      .filter((slot) => !blocked.has(slot.time))
      .filter((slot) => {
        const slotEnd = minutesToTime(timeToMinutes(slot.time) + slotMinutes)
        return !breakRanges.some(([start, end]) => slot.time < end && slotEnd > start)
      })
      // Hôm nay chỉ giữ slot chưa bắt đầu — so sánh 'HH:MM' chữ-số là đủ
      .filter((slot) => !nowTime || slot.time > nowTime)
      .map((slot) => {
        const booked = bookedByTime?.get(slot.time) ?? 0
        return {
          time: slot.time,
          capacity: slot.capacity,
          booked,
          remaining: Math.max(0, slot.capacity - booked),
        }
      })

    return { closed: false, slotMinutes, slots, shifts }
  }

  // ===================== Quản trị lịch (admin) =====================

  async putSettings(body: any) {
    const slotMinutes = parseSlotMinutes(body?.slotMinutes, 'Bước slot')
    const breakTimes = parseBreakTimes(body?.breakTimes)
    await this.prisma.salonSetting.upsert({
      where: { id: 1 },
      update: { slotMinutes, breakTimes },
      create: { id: 1, slotMinutes, breakTimes },
    })
    return { ok: true, slotMinutes, breakTimes }
  }

  async getTemplates() {
    const templates = await this.prisma.staffShiftTemplate.findMany({
      include: { staff: { select: { name: true } } },
      orderBy: [{ staffId: 'asc' }, { weekday: 'asc' }, { startTime: 'asc' }],
    })
    return {
      templates: templates.map((t) => ({
        id: t.id,
        staffId: t.staffId,
        staffName: t.staff.name,
        weekday: t.weekday,
        startTime: t.startTime,
        endTime: t.endTime,
      })),
    }
  }

  /**
   * Bulk replace lịch tuần mặc định.
   * Có `staffIdParam` → chỉ thay lịch của nhân viên đó (UI lưu theo từng NV);
   * không có → thay toàn bộ như cũ.
   */
  async putTemplates(body: any, staffIdParam?: string) {
    const raw = Array.isArray(body?.templates) ? body.templates : null
    if (!raw)
      throw new HttpException(
        { error: 'Danh sách lịch tuần không hợp lệ.' },
        HttpStatus.BAD_REQUEST,
      )

    const parsed = []
    for (const item of raw) {
      const staffId = typeof item?.staffId === 'number' ? item.staffId : Number(item?.staffId)
      const weekday = typeof item?.weekday === 'number' ? item.weekday : Number(item?.weekday)
      if (!Number.isInteger(staffId) || !Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
        throw new HttpException(
          { error: 'Nhân viên hoặc thứ trong tuần không hợp lệ.' },
          HttpStatus.BAD_REQUEST,
        )
      }
      const startTime = parseTime(item?.startTime, 'Giờ bắt đầu')
      const endTime = parseTime(item?.endTime, 'Giờ kết thúc')
      if (!isStartBeforeEnd(startTime, endTime)) {
        throw new HttpException(
          { error: 'Giờ kết thúc phải sau giờ bắt đầu.' },
          HttpStatus.BAD_REQUEST,
        )
      }
      parsed.push({ staffId, weekday, startTime, endTime })
    }

    let scopeStaffId: number | null = null
    if (staffIdParam !== undefined && staffIdParam !== '') {
      scopeStaffId = Number(staffIdParam)
      if (!Number.isInteger(scopeStaffId)) {
        throw new HttpException({ error: 'Nhân viên không hợp lệ.' }, HttpStatus.BAD_REQUEST)
      }
      if (parsed.some((t) => t.staffId !== scopeStaffId)) {
        throw new HttpException(
          { error: 'Danh sách lịch tuần phải thuộc về nhân viên đang chọn.' },
          HttpStatus.BAD_REQUEST,
        )
      }
    }

    const staffIds = new Set(scopeStaffId !== null ? [scopeStaffId] : parsed.map((t) => t.staffId))
    for (const staffId of staffIds) {
      const staff = await this.prisma.staff.findUnique({
        where: { id: staffId },
        select: { id: true },
      })
      if (!staff) throw new NotFoundException({ error: 'Nhân viên không tồn tại.' })
    }

    await this.prisma.$transaction([
      this.prisma.staffShiftTemplate.deleteMany({
        where: scopeStaffId !== null ? { staffId: scopeStaffId } : {},
      }),
      ...parsed.map((t) => this.prisma.staffShiftTemplate.create({ data: t })),
    ])
    return this.getTemplates()
  }

  /** Cấu hình + lịch effective của một ngày (cho trang chỉnh lịch theo ngày) */
  async getDayDetail(date: string) {
    const validDate = parseDate(date)
    const [availability, daySchedule, shiftRows, dayOffRows, templateRows] = await Promise.all([
      this.getDayAvailability(validDate),
      this.prisma.daySchedule.findUnique({ where: { date: validDate } }),
      this.prisma.staffShift.findMany({ where: { date: validDate } }),
      this.prisma.staffDayOff.findMany({ where: { date: validDate } }),
      this.prisma.staffShiftTemplate.findMany({
        where: { weekday: weekdayOf(validDate) },
        include: { staff: { select: { name: true } } },
      }),
    ])

    const overrideShifts = await this.withNames(
      shiftRows.map((r) => ({ staffId: r.staffId, startTime: r.startTime, endTime: r.endTime })),
    )
    const templateShifts = await this.withNames(
      templateRows.map((t) => ({ staffId: t.staffId, startTime: t.startTime, endTime: t.endTime })),
    )

    return {
      date: validDate,
      weekday: weekdayOf(validDate),
      hasOverride: daySchedule !== null || shiftRows.length > 0 || dayOffRows.length > 0,
      daySchedule: daySchedule
        ? {
            isClosed: daySchedule.isClosed,
            slotMinutes: daySchedule.slotMinutes,
            blockedTimes: daySchedule.blockedTimes,
          }
        : null,
      templateShifts: templateShifts.sort(
        (a, b) => a.staffId - b.staffId || a.startTime.localeCompare(b.startTime),
      ),
      overrideShifts: overrideShifts.sort(
        (a, b) => a.staffId - b.staffId || a.startTime.localeCompare(b.startTime),
      ),
      effective: {
        closed: availability.closed,
        slotMinutes: availability.slotMinutes,
        slots: availability.slots,
        shifts: availability.shifts,
      },
    }
  }

  private async withNames(
    rows: { staffId: number; startTime: string; endTime: string }[],
  ): Promise<RosterShift[]> {
    if (rows.length === 0) return []
    const staffRows = await this.prisma.staff.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.staffId))] } },
      select: { id: true, name: true },
    })
    const names = new Map(staffRows.map((s) => [s.id, s.name]))
    return rows.map((row) => ({
      staffId: row.staffId,
      staffName: names.get(row.staffId) ?? `#${row.staffId}`,
      startTime: row.startTime,
      endTime: row.endTime,
    }))
  }

  /**
   * Lưu cấu hình một ngày (full replace):
   * DaySchedule upsert + StaffShift thay toàn bộ + StaffDayOff rebuild
   * (staff có lịch tuần nhưng không nằm trong shifts ngày đó → nghỉ riêng).
   */
  async putDay(date: string, body: any) {
    const validDate = parseDate(date)
    const isClosed = body?.isClosed === true
    const slotMinutes =
      body?.slotMinutes === null || body?.slotMinutes === undefined
        ? null
        : parseSlotMinutes(body.slotMinutes, 'Bước slot')

    const rawBlocked: unknown[] = Array.isArray(body?.blockedTimes) ? body.blockedTimes : []
    const blockedTimes: string[] = [
      ...new Set(rawBlocked.map((time) => parseTime(time, 'Khung giờ bị chặn'))),
    ].sort()

    const rawShifts = Array.isArray(body?.shifts) ? body.shifts : []
    const shifts = []
    for (const item of rawShifts) {
      const staffId = typeof item?.staffId === 'number' ? item.staffId : Number(item?.staffId)
      if (!Number.isInteger(staffId)) {
        throw new HttpException(
          { error: 'Nhân viên trong ca làm không hợp lệ.' },
          HttpStatus.BAD_REQUEST,
        )
      }
      const startTime = parseTime(item?.startTime, 'Giờ bắt đầu')
      const endTime = parseTime(item?.endTime, 'Giờ kết thúc')
      if (!isStartBeforeEnd(startTime, endTime)) {
        throw new HttpException(
          { error: 'Giờ kết thúc phải sau giờ bắt đầu.' },
          HttpStatus.BAD_REQUEST,
        )
      }
      shifts.push({ staffId, startTime, endTime })
    }
    const staffIds = [...new Set(shifts.map((s) => s.staffId))]
    for (const staffId of staffIds) {
      const staff = await this.prisma.staff.findUnique({
        where: { id: staffId },
        select: { id: true },
      })
      if (!staff) throw new NotFoundException({ error: 'Nhân viên không tồn tại.' })
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.daySchedule.upsert({
        where: { date: validDate },
        update: { isClosed, slotMinutes, blockedTimes },
        create: { date: validDate, isClosed, slotMinutes, blockedTimes },
      })
      await tx.staffShift.deleteMany({ where: { date: validDate } })
      if (shifts.length > 0)
        await tx.staffShift.createMany({ data: shifts.map((s) => ({ ...s, date: validDate })) })

      // Nghỉ riêng: staff có lịch tuần đúng thứ đó nhưng admin không đưa vào shifts
      await tx.staffDayOff.deleteMany({ where: { date: validDate } })
      if (!isClosed) {
        const templateStaffIds = new Set(
          (
            await tx.staffShiftTemplate.findMany({
              where: { weekday: weekdayOf(validDate) },
              select: { staffId: true },
            })
          ).map((t) => t.staffId),
        )
        const shiftStaffIds = new Set(shifts.map((s) => s.staffId))
        const dayOffs = [...templateStaffIds]
          .filter((staffId) => !shiftStaffIds.has(staffId))
          .map((staffId) => ({ staffId, date: validDate }))
        if (dayOffs.length > 0) await tx.staffDayOff.createMany({ data: dayOffs })
      }
    })

    return { ok: true, ...(await this.getDayDetail(validDate)) }
  }

  /** Xoá mọi chỉnh riêng của một ngày — quay về lịch tuần mặc định */
  async removeDayOverride(date: string) {
    const validDate = parseDate(date)
    await this.prisma.$transaction([
      this.prisma.daySchedule.deleteMany({ where: { date: validDate } }),
      this.prisma.staffShift.deleteMany({ where: { date: validDate } }),
      this.prisma.staffDayOff.deleteMany({ where: { date: validDate } }),
    ])
    return { ok: true }
  }
}
