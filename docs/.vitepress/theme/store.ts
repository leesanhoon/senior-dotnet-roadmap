// Lưu tiến độ trong localStorage của trình duyệt
const KEY = 'senior-net:tasks'             // id task -> true (đã xong)
const MANUAL_OFF = 'senior-net:manual-off' // id task người học tự bỏ tick -> không tự tick lại
const READ = 'senior-net:read'             // id task -> { t: giây đã đọc, end: đã cuộn tới cuối phần }
const LAST = 'senior-net:last'             // bài đang học gần nhất

const ls = () => (typeof localStorage === 'undefined' ? null : localStorage)
function get<T>(k: string, d: T): T { try { return JSON.parse(ls()?.getItem(k) || 'null') ?? d } catch { return d } }
function set(k: string, v: unknown) { ls()?.setItem(k, JSON.stringify(v)) }
const emit = () => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('senior-net:tasks')) }

export function loadTasks(): Record<string, boolean> { return get(KEY, {}) }

/** Người học tự tick / bỏ tick */
export function saveTask(id: string, done: boolean) {
  const t = loadTasks(); const off = get<Record<string, boolean>>(MANUAL_OFF, {})
  if (done) { t[id] = true; delete off[id] } else { delete t[id]; off[id] = true }
  set(KEY, t); set(MANUAL_OFF, off); emit()
}

/** Hệ thống tự đánh dấu xong khi đọc đủ; tôn trọng việc người học đã tự bỏ tick */
export function autoComplete(id: string): boolean {
  const t = loadTasks()
  if (t[id] || get<Record<string, boolean>>(MANUAL_OFF, {})[id]) return false
  t[id] = true; set(KEY, t); emit(); return true
}

export type ReadState = Record<string, { t: number; end?: boolean }>
export function loadRead(): ReadState { return get(READ, {}) }
export function saveRead(r: ReadState) { set(READ, r) }

export interface LastLesson { path: string; title: string; scroll: number; at: number }
export function loadLast(): LastLesson | null { return get<LastLesson | null>(LAST, null) }
export function saveLast(l: LastLesson) { set(LAST, l) }

export const STORE_KEYS = [KEY, MANUAL_OFF, READ, LAST, 'senior-net:cards', 'senior-net:learn']
