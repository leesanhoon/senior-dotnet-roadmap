// Trạng thái học kiểu Duolingo, lưu localStorage 'senior-net:learn'
export interface QState { box: number; due: number; seen: number; wrong: number }
export interface LearnState {
  done: Record<string, { stars: number; best: number; at: number }> // chặng đã xong: key w1d1
  q: Record<string, QState>          // trạng thái từng câu cho ôn ngắt quãng
  xp: number
  days: Record<string, number>       // 'YYYY-MM-DD' -> XP trong ngày
  goal: number                       // mục tiêu XP/ngày
  freeze: number                     // số "đá giữ chuỗi" còn lại
  frozen: string[]                   // các ngày đã dùng đá
  skip: Record<string, boolean>      // chặng mở khoá bằng nhảy cóc
}
const KEY = 'senior-net:learn'
const DAY = 86400000
// khoảng ôn lại theo hộp Leitner: hộp 0..5
const INTERVAL = [0, 1, 3, 7, 16, 35].map(d => d * DAY)

export function emptyState(): LearnState { return { done: {}, q: {}, xp: 0, days: {}, goal: 30, freeze: 1, frozen: [], skip: {} } }
export function load(): LearnState {
  if (typeof localStorage === 'undefined') return emptyState()
  try { return { ...emptyState(), ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return emptyState() }
}
export function save(s: LearnState) {
  localStorage.setItem(KEY, JSON.stringify(s))
  window.dispatchEvent(new CustomEvent('senior-net:learn'))
}

export const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Ghi kết quả 1 câu trả lời vào lịch ôn */
export function grade(s: LearnState, id: string, correct: boolean, now = Date.now()) {
  const st = s.q[id] || { box: 0, due: now, seen: 0, wrong: 0 }
  st.seen++
  if (correct) st.box = Math.min(5, st.box + 1); else { st.box = 0; st.wrong++ }
  st.due = now + (correct ? INTERVAL[st.box] : 10 * 60 * 1000) // sai: ôn lại sau 10 phút
  s.q[id] = st
}

export function addXp(s: LearnState, n: number, now = Date.now()) {
  s.xp += n
  const k = dayKey(now)
  s.days[k] = (s.days[k] || 0) + n
}

/** Chuỗi ngày học liên tiếp (tính cả ngày dùng đá giữ chuỗi). Hôm nay chưa học thì vẫn giữ chuỗi tới hôm qua. */
export function streak(s: LearnState, now = Date.now()) {
  const active = (k: string) => (s.days[k] || 0) > 0 || s.frozen.includes(k)
  let n = 0
  let t = now
  if (!active(dayKey(t))) t -= DAY
  while (active(dayKey(t))) { n++; t -= DAY }
  return n
}

/** Nếu hôm qua bỏ lỡ và còn đá thì tự dùng đá để giữ chuỗi. Trả về true nếu đã dùng. */
export function autoFreeze(s: LearnState, now = Date.now()) {
  const y = dayKey(now - DAY), y2 = dayKey(now - 2 * DAY)
  const active = (k: string) => (s.days[k] || 0) > 0 || s.frozen.includes(k)
  if (!active(y) && active(y2) && s.freeze > 0) { s.freeze--; s.frozen.push(y); return true }
  return false
}

export function dueIds(s: LearnState, now = Date.now()) {
  return Object.entries(s.q).filter(([, v]) => v.due <= now).sort((a, b) => a[1].due - b[1].due).map(([k]) => k)
}

export const xpForLesson = (correct: number, total: number) => 10 + Math.round((correct / total) * 10)
export const starsFor = (correct: number, total: number) => (correct === total ? 3 : correct / total >= 0.8 ? 2 : 1)
