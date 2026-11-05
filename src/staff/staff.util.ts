import { isValidDateString, isValidPhone, normalizePhone } from '../common/utils/booking.util'

/** Mật khẩu mặc định cho mọi tài khoản staff lúc tạo và khi admin đặt lại */
export const DEFAULT_STAFF_PASSWORD = 'Kaylee@2026'

/** Bỏ dấu tiếng Việt: "Nguyễn" → "nguyen", "đ" → "d" */
function normalizeAscii(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
}

/**
 * Sinh username từ họ tên + năm sinh: tên (từ cuối) + chữ cái đầu họ và tên đệm + năm sinh.
 * VD: "Nguyễn Ngọc Hài Nhi" sinh 2002 → nhinnh2002. Tên một từ: "Hải" 2002 → hai2002.
 */
export function buildBaseUsername(name: string, dob: string): string {
  const year = dob.slice(0, 4)
  const words = normalizeAscii(name)
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean)
  if (words.length === 0) return `staff${year}`
  const given = words[words.length - 1]
  const initials = words
    .slice(0, -1)
    .map((word) => word[0])
    .join('')
  const base = `${given}${initials}${year}`
  return base || `staff${year}`
}

/** Xử lý trùng username: nối hậu tố b, c, d... trước khi trả về null (hiếm khi xảy ra) */
export function nextUsernameCandidate(base: string, attempt: number): string {
  const suffix = String.fromCharCode(97 + attempt) // 'b', 'c', ...
  return `${base}${suffix}`
}

export function validateStaffInput(
  body: any,
):
  | { error: string }
  | { data: { name: string; dob: string; phone: string | null; photoUrl: string | null } } {
  const name = typeof body?.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : ''
  if (name.length < 2 || name.length > 80) {
    return { error: 'Vui lòng nhập họ và tên nhân viên.' }
  }

  const dob = typeof body?.dob === 'string' ? body.dob.trim() : ''
  if (!isValidDateString(dob)) return { error: 'Ngày sinh không hợp lệ.' }
  if (dob > new Date().toISOString().slice(0, 10)) {
    return { error: 'Ngày sinh không thể ở tương lai.' }
  }

  const phone = normalizePhone(body?.phone)
  if (phone && !isValidPhone(phone)) {
    return {
      error: 'Số điện thoại không hợp lệ. Vui lòng nhập số di động Việt Nam (VD: 0912345678).',
    }
  }

  const photoUrl = typeof body?.photoUrl === 'string' ? body.photoUrl.trim() : ''
  if (photoUrl) {
    if (!photoUrl.startsWith('data:image/')) return { error: 'Ảnh đại diện không hợp lệ.' }
    if (photoUrl.length > 800_000) {
      return { error: 'Ảnh đại diện quá lớn. Vui lòng chọn ảnh khác.' }
    }
  }

  return { data: { name, dob, phone: phone || null, photoUrl: photoUrl || null } }
}
