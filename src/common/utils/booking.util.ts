// Port từ lib/booking.ts của kaylee-admin — logic dùng chung cho API admin và API công khai.
// Giữ nguyên mọi message lỗi tiếng Việt để frontend hiển thị không đổi.

export type BookingService = {
  vi: string
  en: string
  price: string
  category: string
  isCustom?: boolean
}

export function toDateString(date: Date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function todayDateString() {
  return toDateString(new Date())
}

export function nowTimeString() {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

export function isValidDateString(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

export function isValidTimeString(value: unknown) {
  return typeof value === 'string' && /^\d{2}:\d{2}$/.test(value)
}

// Chuẩn hoá về dạng 10 số bắt đầu bằng 0: bỏ dấu cách . - ( ) và đổi đầu +84/84 → 0
export function normalizePhone(raw: unknown) {
  if (typeof raw !== 'string') return ''
  let phone = raw.replace(/[\s.\-()]/g, '')
  if (/^\+84/.test(phone)) phone = `0${phone.slice(3)}`
  else if (/^84\d{9}$/.test(phone)) phone = `0${phone.slice(2)}`
  return phone
}

// Số di động Việt Nam: 10 số, đầu 03/05/07/08/09 (VD 0912345678)
export function isValidPhone(phone: string) {
  return /^0(3|5|7|8|9)\d{8}$/.test(phone)
}

// '400.000' → 400000, '200.000 – 250.000' → 200000 (giá từ), '30.000/bộ' → 30000;
// vẫn nhận '400k' kiểu cũ để tính đúng booking tạo trước khi đổi format
export function parsePriceVnd(price: string) {
  const kMatch = price.match(/(\d+)\s*k/i)
  if (kMatch) return Number(kMatch[1]) * 1000
  const match = price.match(/(\d{1,3}(?:[.,]\d{3})+|\d+)/)
  return match ? Number(match[1].replace(/[.,]/g, '')) : 0
}

// Hiển thị giá kèm ₫ sau từng mốc số: '400.000' → '400.000₫', '30.000/bộ' → '30.000₫/bộ',
// '200.000 – 250.000' → '200.000₫ – 250.000₫'
export function formatPriceVnd(price: string) {
  return price.replace(/(\d[\d.,]*\d|\d)/g, '$1₫')
}

// Sanitize mảng dịch vụ từ body + tính tổng tiền — dùng chung cho tạo đơn và sửa dịch vụ đơn
export function parseServicesList(
  raw: unknown,
): { error: string } | { services: BookingService[]; totalPrice: number } {
  const rawServices = Array.isArray(raw) ? raw : []
  const services: BookingService[] = rawServices
    .slice(0, 10)
    .filter(
      (service: any) =>
        service && typeof service.vi === 'string' && typeof service.price === 'string',
    )
    .map((service: any) => ({
      vi: service.vi.slice(0, 120),
      en: typeof service.en === 'string' ? service.en.slice(0, 120) : service.vi.slice(0, 120),
      price: service.price.slice(0, 40),
      category: typeof service.category === 'string' ? service.category.slice(0, 60) : 'Khác',
      // Dịch vụ tự điền tại quầy (không có trong danh mục): chỉ là cờ đánh dấu
      ...(service.isCustom === true ? { isCustom: true } : {}),
    }))
  if (services.length === 0) return { error: 'Vui lòng chọn ít nhất một dịch vụ.' }

  const totalPrice = services.reduce((total, service) => total + parsePriceVnd(service.price), 0)
  return { services, totalPrice }
}

export type ValidatedBooking = {
  name: string
  phone: string
  date: string
  time: string
  services: BookingService[]
  totalPrice: number
}

// Dùng chung cho API công khai (app client) và API admin; util chỉ kiểm format —
// việc bắt buộc SĐT do service quyết định (hiện tại: mọi lịch đều cần SĐT)
export function validateBookingInput(body: any): { error: string } | { data: ValidatedBooking } {
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (name.length < 2 || name.length > 80) return { error: 'Vui lòng nhập họ và tên.' }

  const phone = normalizePhone(body?.phone)
  if (phone && !isValidPhone(phone)) {
    return {
      error: 'Số điện thoại không hợp lệ. Vui lòng nhập số di động Việt Nam (VD: 0912345678).',
    }
  }

  const date = body?.date
  if (!isValidDateString(date)) return { error: 'Ngày đặt lịch không hợp lệ.' }
  const today = todayDateString()
  if (date < today) return { error: 'Không thể đặt lịch cho ngày đã qua. Vui lòng chọn ngày khác.' }

  const time = body?.time
  // Chỉ kiểm định dạng + quá khứ; slot có hợp lệ theo lịch làm việc ngày đó
  // (và còn chỗ hay không) do BookingsService.assertSlotAvailable kiểm với DB
  if (!isValidTimeString(time))
    return { error: 'Khung giờ không hợp lệ. Vui lòng chọn lại trên lịch.' }
  if (date === today && time <= nowTimeString())
    return { error: 'Khung giờ này đã qua. Vui lòng chọn khung giờ khác.' }

  const parsed = parseServicesList(body?.services)
  if ('error' in parsed) return parsed
  return {
    data: { name, phone, date, time, services: parsed.services, totalPrice: parsed.totalPrice },
  }
}
