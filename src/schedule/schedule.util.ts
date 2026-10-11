// Toán học thuần cho lịch làm việc: đổi phút ↔ 'HH:MM', sinh slot từ các ca làm.
// Thời gian dạng 'HH:MM' luôn có số 0 đứng đầu nên so sánh chữ-số (lexicographic) cho kết quả đúng.

export type ShiftInterval = { startTime: string; endTime: string }

export function timeToMinutes(time: string) {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

export function minutesToTime(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Thứ trong tuần từ 'YYYY-MM-DD' theo quy ước JS: 0 = Chủ nhật .. 6 = Thứ bảy */
export function weekdayOf(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}

export function isStartBeforeEnd(startTime: string, endTime: string) {
  return timeToMinutes(startTime) < timeToMinutes(endTime)
}

/**
 * Sinh lưới slot từ ca sớm nhất tới ca muộn nhất, bước `slotMinutes` phút.
 * Capacity của slot = số ca chứa trọn slot đó (slot 1 ca thì 1 khách, 2 ca thì 2 khách).
 * Slot không nằm trọn trong ca nào thì bỏ (VD khoảng nghỉ trưa giữa 2 ca).
 */
export function buildSlots(shifts: ShiftInterval[], slotMinutes: number) {
  if (shifts.length === 0 || slotMinutes <= 0) return []
  const first = Math.min(...shifts.map((s) => timeToMinutes(s.startTime)))
  const last = Math.max(...shifts.map((s) => timeToMinutes(s.endTime)))
  const slots: { time: string; capacity: number }[] = []
  for (let t = first; t + slotMinutes <= last; t += slotMinutes) {
    const slotEnd = t + slotMinutes
    const capacity = shifts.filter(
      (s) => timeToMinutes(s.startTime) <= t && timeToMinutes(s.endTime) >= slotEnd,
    ).length
    if (capacity > 0) slots.push({ time: minutesToTime(t), capacity })
  }
  return slots
}
