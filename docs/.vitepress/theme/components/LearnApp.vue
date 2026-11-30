<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { withBase } from 'vitepress'
import type { LWeek, LDay, LQ } from '../../data/learn.data'
import { sfx, soundOn, setSound } from '../sfx'
import { load, save, grade, addXp, streak, autoFreeze, dueIds, dayKey, xpForLesson, starsFor, emptyState, type LearnState } from '../learn-store'

const props = defineProps<{ weeks: LWeek[] }>()
const s = ref<LearnState>(emptyState())
const ready = ref(false)
const persist = () => save(s.value)

// ---------- dữ liệu ----------
const allDays = computed(() => props.weeks.flatMap(w => w.days))
const qIndex = computed(() => { const m = new Map<string, { q: LQ; day: LDay }>(); for (const d of allDays.value) for (const q of d.questions) m.set(q.id, { q, day: d }); return m })
const isDone = (d: LDay) => !!s.value.done[d.key]
function unlocked(d: LDay) {
  const i = allDays.value.indexOf(d)
  return i <= 0 || isDone(d) || isDone(allDays.value[i - 1]) || !!s.value.skip[d.key]
}
const current = computed(() => allDays.value.find(d => !isDone(d) && unlocked(d)) || allDays.value.find(d => !isDone(d)))
const todayXp = computed(() => s.value.days[dayKey()] || 0)
const streakN = computed(() => streak(s.value))
const due = computed(() => dueIds(s.value).filter(id => qIndex.value.has(id)))
const doneCount = computed(() => allDays.value.filter(isDone).length)
const last7 = computed(() => Array.from({ length: 7 }, (_, i) => { const t = Date.now() - (6 - i) * 86400000; const k = dayKey(t); return { k, xp: s.value.days[k] || 0, frozen: s.value.frozen.includes(k), d: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(t).getDay()] } }))

// ---------- phiên học (xen kẽ: thẻ → câu về thẻ đó → thẻ tiếp …) ----------
type Mode = 'path' | 'learn' | 'end' | 'fail'
const mode = ref<Mode>('path')
const lesson = ref<LDay | null>(null)
const isReview = ref(false)
const MAX_HEARTS = 5
interface Item {
  q: LQ; order: number[]; firstTry: boolean
  tokens?: string[]; bank?: number[]          // order / build
  left?: number[]; right?: number[]           // match
}
type Step = { kind: 'card'; idx: number } | { kind: 'q'; item: Item }
const steps = ref<Step[]>([])
const stepIdx = ref(0)
const step = computed(() => steps.value[stepIdx.value])
const item = computed(() => step.value?.kind === 'q' ? step.value.item : null)
const cardIdx = computed(() => step.value?.kind === 'card' ? step.value.idx : -1)
const totalQ = ref(0)
const correctFirst = ref(0)
const doneQ = ref(0)
const hearts = ref(MAX_HEARTS)
const heartLost = ref(false)
const combo = ref(0)
const maxCombo = ref(0)
const toast = ref('')
const checked = ref(false)
const lastCorrect = ref(false)
const result = ref<{ xp: number; stars: number; acc: number; streakUp: boolean; review: boolean; combo: number; hearts: number } | null>(null)
const frozeMsg = ref('')
// trạng thái từng loại câu
const picked = ref<number | null>(null)
const seq = ref<number[]>([])
const mSel = ref<{ side: 'l' | 'r'; i: number } | null>(null)
const mDone = ref<number[]>([])
const mBad = ref<[number, number] | null>(null)
const mMistakes = ref(0)

const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]] } return b }
const notSorted = (n: number) => { if (n < 2) return [...Array(n).keys()]; let o; do { o = shuffle([...Array(n).keys()]) } while (o.every((v, i) => v === i)); return o }
const GAMES = ['match', 'order', 'build']
function makeItem(q: LQ): Item {
  if (q.type === 'match') return { q, order: [], firstTry: true, left: notSorted(q.pairs!.length), right: notSorted(q.pairs!.length) }
  if (q.type === 'order') return { q, order: [], firstTry: true, tokens: q.items!, bank: notSorted(q.items!.length) }
  if (q.type === 'build') { const t = [...(q.answer as string[]), ...(q.distractors || [])]; return { q, order: [], firstTry: true, tokens: t, bank: shuffle([...t.keys()]) } }
  const n = q.type === 'tf' ? 2 : q.options!.length
  return { q, order: q.type === 'tf' ? [0, 1] : shuffle([...Array(n).keys()]), firstTry: true }
}
const optLabel = (it: Item, i: number) => it.q.type === 'tf' ? (i === 0 ? 'Đúng' : 'Sai') : it.q.options![i]
const isRight = (it: Item, i: number) => it.q.type === 'tf' ? (i === 0) === it.q.answer : i === it.q.answer
const typeLabel: Record<string, string> = { mcq: 'Chọn đáp án đúng', tf: 'Đúng hay sai?', fill: 'Điền vào chỗ trống', output: 'Đoạn code in ra gì?', match: 'Nối các cặp tương ứng', order: 'Sắp xếp đúng thứ tự', build: 'Ghép các mảnh thành câu đúng' }
const NOSPACE_BEFORE = /^[.,;:)\]}>?!]|^\(|^<|^\[/
const NOSPACE_AFTER = /[([{<.]$/
function joinPieces(p: string[]) { return p.reduce((acc, x, i) => i === 0 ? x : acc + (NOSPACE_BEFORE.test(x) || NOSPACE_AFTER.test(p[i - 1]) ? '' : ' ') + x, '') }
const buildAnswer = computed(() => item.value?.q.type === 'build' ? joinPieces(item.value.q.answer as string[]) : '')

function top() { window.scrollTo({ top: 0 }) }
function resetStepState() { picked.value = null; seq.value = []; mSel.value = null; mDone.value = []; mBad.value = null; mMistakes.value = 0; checked.value = false; heartLost.value = false }
function buildSteps(d: LDay): Step[] {
  const out: Step[] = []
  const byCard = (i: number) => d.questions.filter(q => q.card === i)
  const sortQ = (qs: LQ[]) => [...shuffle(qs.filter(q => !GAMES.includes(q.type))), ...qs.filter(q => GAMES.includes(q.type))]
  d.cards.forEach((_, i) => {
    out.push({ kind: 'card', idx: i })
    for (const q of sortQ(byCard(i))) out.push({ kind: 'q', item: makeItem(q) })
  })
  const rest = d.questions.filter(q => q.card < 0 || q.card >= d.cards.length) // dữ liệu chưa gắn thẻ
  for (const q of sortQ(rest)) out.push({ kind: 'q', item: makeItem(q) })
  return out
}
function begin(st: Step[], review: boolean) {
  steps.value = st; stepIdx.value = 0; isReview.value = review
  totalQ.value = st.filter(x => x.kind === 'q').length
  correctFirst.value = 0; doneQ.value = 0; combo.value = 0; maxCombo.value = 0; hearts.value = MAX_HEARTS; toast.value = ''
  resetStepState(); mode.value = 'learn'; top()
}
function startLesson(d: LDay) {
  if (!unlocked(d)) return
  lesson.value = d; begin(buildSteps(d), false)
}
function startReview() {
  let ids = due.value.slice(0, 10)
  if (!ids.length) ids = Object.entries(s.value.q).filter(([id]) => qIndex.value.has(id)).sort((a, b) => b[1].wrong - a[1].wrong || a[1].box - b[1].box).slice(0, 10).map(([id]) => id)
  if (!ids.length) return
  lesson.value = null
  begin(shuffle(ids).map(id => ({ kind: 'q', item: makeItem(qIndex.value.get(id)!.q) }) as Step), true)
}
function skipTo(d: LDay) {
  if (!confirm(`Nhảy cóc tới "${d.title}"? Các chặng trước vẫn học lại được bất cứ lúc nào.`)) return
  s.value.skip[d.key] = true; persist(); startLesson(d)
}

// ----- thao tác từng loại câu -----
function pick(i: number) { if (!checked.value) { picked.value = i; sfx.tap() } }
function addTok(i: number) { if (!checked.value && !seq.value.includes(i)) { seq.value.push(i); sfx.tap() } }
function removeTok(k: number) { if (!checked.value) { seq.value.splice(k, 1); sfx.tap() } }
function mClick(side: 'l' | 'r', i: number) {
  if (checked.value || mDone.value.includes(i)) return
  if (!mSel.value || mSel.value.side === side) { mSel.value = { side, i }; sfx.tap(); return }
  const l = side === 'l' ? i : mSel.value.i, r = side === 'r' ? i : mSel.value.i
  mSel.value = null
  if (l === r) {
    mDone.value.push(l); sfx.match()
    if (mDone.value.length === item.value!.q.pairs!.length) setTimeout(() => settle(mMistakes.value === 0, true), 250)
  } else {
    mMistakes.value++; mBad.value = [l, r]; sfx.wrong(); setTimeout(() => { mBad.value = null }, 450)
  }
}
const canCheck = computed(() => {
  const it = item.value; if (!it) return false
  if (it.q.type === 'order') return seq.value.length === it.tokens!.length
  if (it.q.type === 'build') return seq.value.length > 0
  if (it.q.type === 'match') return false
  return picked.value !== null
})
function check() {
  const it = item.value; if (!it || checked.value || !canCheck.value) return
  let ok: boolean
  if (it.q.type === 'order') ok = seq.value.every((v, k) => v === k)
  else if (it.q.type === 'build') { const ans = it.q.answer as string[]; ok = seq.value.length === ans.length && seq.value.every((v, k) => it.tokens![v] === ans[k]) }
  else ok = isRight(it, picked.value!)
  settle(ok, false)
}
/** chốt kết quả 1 câu. matchDone: câu nối cặp đã xong (không bị hỏi lại) */
function settle(ok: boolean, matchDone: boolean) {
  const it = item.value!; checked.value = true; lastCorrect.value = ok
  grade(s.value, it.q.id, ok)
  if (ok) {
    combo.value++; maxCombo.value = Math.max(maxCombo.value, combo.value)
    if (it.firstTry) correctFirst.value++
    if ([3, 5, 10, 15].includes(combo.value)) { toast.value = `${combo.value} câu đúng liên tiếp!`; sfx.combo(); setTimeout(() => { toast.value = '' }, 1600) } else sfx.correct()
  } else {
    combo.value = 0; sfx.wrong()
    if (!isReview.value && !matchDone) { hearts.value--; heartLost.value = true; setTimeout(() => sfx.heart(), 200) }
  }
  if (matchDone) lastCorrect.value = true // nối xong rồi, coi như qua, chỉ không được điểm "đúng ngay lần đầu"
  persist()
}
function next() {
  const st = step.value
  if (st?.kind === 'q') {
    if (!lastCorrect.value) { // sai: đưa câu xuống cuối để làm lại
      const it = st.item; it.firstTry = false
      steps.value.push({ kind: 'q', item: { ...makeItem(it.q), firstTry: false } })
    } else doneQ.value++
    if (hearts.value <= 0) { mode.value = 'fail'; sfx.fail(); top(); return }
  }
  stepIdx.value++
  resetStepState()
  if (stepIdx.value >= steps.value.length) finish()
  else top()
}
function finish() {
  const before = streakN.value
  const acc = totalQ.value ? Math.round(correctFirst.value / totalQ.value * 100) : 100
  let xp: number
  const bonus = (maxCombo.value >= 5 ? 3 : 0) + (hearts.value === MAX_HEARTS ? 2 : 0)
  if (isReview.value) xp = 5 + correctFirst.value
  else {
    xp = xpForLesson(correctFirst.value, totalQ.value) + bonus
    const st = starsFor(correctFirst.value, totalQ.value)
    const prev = s.value.done[lesson.value!.key]
    if (prev) xp = Math.ceil(xp / 2)
    s.value.done[lesson.value!.key] = { stars: Math.max(st, prev?.stars || 0), best: Math.max(acc, prev?.best || 0), at: Date.now() }
  }
  addXp(s.value, xp); persist(); sfx.finish()
  result.value = { xp, stars: isReview.value ? 0 : starsFor(correctFirst.value, totalQ.value), acc, streakUp: streakN.value > before, review: isReview.value, combo: maxCombo.value, hearts: hearts.value }
  mode.value = 'end'; top()
}
function quit() { if (mode.value !== 'learn' || confirm('Thoát bài? Tiến độ của chặng này sẽ không được lưu.')) { mode.value = 'path'; nextTick(scrollToCurrent) } }
function scrollToCurrent() { document.querySelector('.node.current')?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }
function setGoal(g: number) { s.value.goal = g; persist() }
const sound = ref(true)
function toggleSound() { sound.value = !sound.value; setSound(sound.value); if (sound.value) sfx.correct() }

function onKey(e: KeyboardEvent) {
  if (mode.value !== 'learn' || !step.value) return
  if ((e.target as HTMLElement)?.tagName === 'SELECT') return
  if (step.value.kind === 'card') { if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); next() } return }
  const it = item.value!
  if (!checked.value && ['mcq', 'tf', 'fill', 'output'].includes(it.q.type) && /^[1-4]$/.test(e.key) && +e.key <= it.order.length) pick(it.order[+e.key - 1])
  if (!checked.value && e.key === 'Backspace' && seq.value.length) removeTok(seq.value.length - 1)
  if (e.key === 'Enter') { e.preventDefault(); checked.value ? next() : check() }
}
const progressPct = computed(() => { const t = steps.value.length; return t ? Math.round(stepIdx.value / t * 100) : 0 })

onMounted(() => {
  s.value = load()
  sound.value = soundOn()
  if (localStorage.getItem('senior-net:debug')) (window as any).__learn = { item, isRight }
  if (autoFreeze(s.value)) { persist(); frozeMsg.value = 'Hôm qua bạn nghỉ — đã dùng 1 🧊 đá giữ chuỗi để giữ nguyên chuỗi ngày.' }
  // thưởng 1 đá mỗi 7 ngày liên tiếp (tối đa 2)
  ready.value = true
  window.addEventListener('keydown', onKey)
  window.addEventListener('scroll', onScroll, { passive: true })
  nextTick(() => setTimeout(scrollToCurrent, 200))
})
onUnmounted(() => { window.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll) })

const weekDone = (w: LWeek) => w.days.filter(isDone).length
const viewUnit = ref(0)
function onScroll() {
  let v = 0
  for (const w of props.weeks) { const el = document.getElementById('unit-' + w.week); if (el && el.getBoundingClientRect().top < innerHeight * 0.4) v = w.week }
  viewUnit.value = v
}
function goUnit(n: number) { document.getElementById('unit-' + n)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
const isSummary = (t: string) => /nhớ nhanh|tóm tắt/i.test(t)
/** Lấy các cụm in đậm trong thẻ làm "từ khoá cần nhớ" (bỏ trùng, tối đa 6) */
function keywords(html: string) {
  const out: string[] = []
  for (const m of html.matchAll(/<strong>(.*?)<\/strong>/g)) {
    const k = m[1].trim()
    if (k && k.replace(/<[^>]+>/g, '').length <= 40 && !out.some(o => o.toLowerCase() === k.toLowerCase())) out.push(k)
  }
  return out.slice(0, 6)
}
const nodeOffset = (i: number) => [0, 44, 66, 44, 0, -44, -66][i % 7]
const goalPct = computed(() => Math.min(100, Math.round(todayXp.value / s.value.goal * 100)))
</script>

<template>
  <div class="lq" :class="'m-' + mode">
    <!-- ======== CON ĐƯỜNG ======== -->
    <div v-if="mode === 'path'" class="pathgrid">
      <!-- cột trái (desktop): mục lục tuần -->
      <nav class="leftnav" aria-label="Các tuần">
        <p class="navtitle">Lộ trình</p>
        <button v-for="w in weeks" :key="w.week" class="wk" :class="['u' + w.week, { active: (viewUnit || current?.week) === w.week }]" @click="goUnit(w.week)">
          <span class="dot">{{ w.week }}</span>
          <span class="wt"><b>{{ w.title }}</b><small>{{ weekDone(w) }}/{{ w.days.length }} chặng</small>
            <i class="wbar"><i :style="{ width: (w.days.length ? weekDone(w) / w.days.length * 100 : 0) + '%' }" /></i></span>
        </button>
      </nav>

      <!-- cột phải (desktop) / đầu trang (mobile): thống kê + mục tiêu -->
      <aside class="side">
    <div class="stats">
      <div class="stat" title="Chuỗi ngày học liên tiếp"><span class="ic">🔥</span><b>{{ ready ? streakN : 0 }}</b><small>ngày</small></div>
      <div class="stat" title="Tổng điểm kinh nghiệm"><span class="ic">⚡</span><b>{{ s.xp }}</b><small>XP</small></div>
      <div class="stat" title="Đá giữ chuỗi: tự dùng khi bạn lỡ nghỉ 1 ngày"><span class="ic">🧊</span><b>{{ s.freeze }}</b><small>đá</small></div>
      <div class="stat" title="Số chặng đã xong"><span class="ic">🏁</span><b>{{ doneCount }}/{{ allDays.length }}</b><small>chặng</small></div>
    </div>


      <div class="goal card">
        <div class="goal-top">
          <span>Mục tiêu hôm nay: <b>{{ todayXp }}/{{ s.goal }} XP</b> {{ todayXp >= s.goal ? '✅' : '' }}</span>
          <select :value="s.goal" @change="setGoal(+($event.target as HTMLSelectElement).value)" aria-label="Mục tiêu XP mỗi ngày">
            <option :value="15">Nhẹ · 15 XP</option><option :value="30">Vừa · 30 XP</option><option :value="50">Chăm · 50 XP</option><option :value="80">Cày · 80 XP</option>
          </select>
        </div>
        <div class="bar"><i :style="{ width: goalPct + '%' }" /></div>
        <div class="week7">
          <span v-for="d in last7" :key="d.k" class="dd" :class="{ on: d.xp > 0, fz: d.frozen, goal: d.xp >= s.goal }" :title="`${d.k}: ${d.xp} XP`">{{ d.frozen ? '🧊' : d.xp > 0 ? '🔥' : '·' }}<small>{{ d.d }}</small></span>
        </div>
        <div class="cta">
          <button v-if="current" class="btn primary" @click="startLesson(current!)">{{ doneCount ? 'Học tiếp' : 'Bắt đầu' }}: {{ current.title }}</button>
          <button class="btn review" :disabled="!Object.keys(s.q).length" @click="startReview">
            🔁 Ôn tập{{ due.length ? ` (${due.length} câu đến hạn)` : '' }}
          </button>
        </div>
        <p v-if="!Object.keys(s.q).length" class="hint">Mục <b>Ôn tập</b> mở sau khi bạn học chặng đầu tiên. Câu nào sai sẽ được hỏi lại sớm, câu nhớ tốt sẽ giãn dần (1 → 3 → 7 → 16 → 35 ngày).</p>
      </div>
      <div class="card tips">
        <p class="navtitle">Cách học</p>
        <ul>
          <li>Học xen kẽ: đọc 1 thẻ → làm ngay câu về thẻ đó → thẻ tiếp. Có nối cặp, sắp thứ tự, ghép mảnh.</li>
          <li>Mỗi chặng có 5 tim, sai mất 1 tim; hết tim thì làm lại chặng.</li>
          <li>Câu sai được hỏi lại cuối bài và trong mục <b>Ôn tập</b>.</li>
          <li>Phím tắt: <kbd>1</kbd>–<kbd>4</kbd> chọn đáp án, <kbd>Enter</kbd> kiểm tra / tiếp tục, <kbd>Backspace</kbd> gỡ mảnh vừa ghép.</li>
        </ul>
      </div>
      </aside>

      <main class="center">
      <p v-if="frozeMsg" class="note">{{ frozeMsg }}</p>

      <section v-for="w in weeks" :id="'unit-' + w.week" :key="w.week" class="unit">
        <div class="unit-head" :class="'u' + w.week">
          <div><small>TUẦN {{ w.week }}</small><h2>{{ w.title }}</h2></div>
          <a v-if="w.week <= 7" :href="withBase(`/weeks/week-${w.week}`)" class="read">📖 Đọc bài đầy đủ</a>
        </div>
        <p v-if="!w.days.length" class="hint center">Đang soạn nội dung tuần này…</p>
        <div class="nodes">
          <div v-for="(d, i) in w.days" :key="d.key" class="nodewrap" :style="{ transform: `translateX(${nodeOffset(i)}px)` }">
            <button class="node" :data-tag="doneCount ? 'HỌC TIẾP' : 'BẮT ĐẦU'" :class="{ done: isDone(d), current: current === d, locked: !unlocked(d), ['u' + w.week]: true }"
              :aria-label="`Ngày ${d.day}: ${d.title}`" @click="unlocked(d) ? startLesson(d) : skipTo(d)">
              <svg v-if="!unlocked(d)" class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm2 0h6V8a3 3 0 0 0-6 0z"/></svg>
              <svg v-else-if="isDone(d) && s.done[d.key].stars === 3" class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5z"/></svg>
              <svg v-else-if="isDone(d)" class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/></svg>
              <svg v-else-if="current === d" class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>
              <svg v-else class="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z"/></svg>
            </button>
            <div class="nlabel">
              <small class="dlabel">NGÀY {{ d.day }}</small>{{ d.title }}
              <span v-if="isDone(d)" class="stars">{{ '★'.repeat(s.done[d.key].stars) }}{{ '☆'.repeat(3 - s.done[d.key].stars) }}</span>
              <span v-else-if="!unlocked(d)" class="skip">bấm để nhảy cóc</span>
            </div>
          </div>
        </div>
      </section>
      <p class="hint center">Tiến độ lưu trên trình duyệt này. Sao lưu / chuyển máy ở trang <a :href="withBase('/progress')">Tiến độ</a>.</p>
      </main>
    </div>

    <!-- ======== PHIÊN HỌC XEN KẼ ======== -->
    <div v-else-if="mode === 'learn' && step" class="session play" :class="'u' + (lesson?.week || item?.q.id.match(/^w(\d)/)?.[1] || 1)">
      <div class="shead">
        <button class="x" aria-label="Thoát" @click="quit">✕</button>
        <div class="bar"><i :style="{ width: progressPct + '%' }" /></div>
        <span v-if="!isReview" class="hearts" :class="{ hit: heartLost }" :title="`Còn ${hearts} tim`">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 21s-7.5-4.6-10-9.2C.3 8.6 2.1 4.5 6 4.5c2.3 0 3.7 1.3 4.5 2.6h3C14.3 5.8 15.7 4.5 18 4.5c3.9 0 5.7 4.1 4 7.3-2.5 4.6-10 9.2-10 9.2z"/></svg>{{ hearts }}
        </span>
        <button class="snd" :aria-label="sound ? 'Tắt âm thanh' : 'Bật âm thanh'" @click="toggleSound">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 9h4l5-4v14l-5-4H4z"/><path v-if="sound" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/><path v-else fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M16 9l5 6M21 9l-5 6"/></svg>
        </button>
      </div>
      <transition name="pop"><div v-if="toast" class="toast">🔥 {{ toast }}</div></transition>

      <transition name="flip" mode="out-in">
        <!-- thẻ kiến thức -->
        <div v-if="step.kind === 'card' && lesson" :key="'c' + stepIdx" class="stage">
          <article class="lcard">
            <div class="lc-top">
              <span class="lc-badge">{{ isSummary(lesson.cards[cardIdx].title) ? 'Nhớ nhanh' : 'Kiến thức mới' }}</span>
              <span class="lc-day">Thẻ {{ cardIdx + 1 }}/{{ lesson.cards.length }}</span>
            </div>
            <h3 v-html="lesson.cards[cardIdx].title" />
            <div class="vp-doc body" v-html="lesson.cards[cardIdx].body" />
            <div v-if="keywords(lesson.cards[cardIdx].body).length" class="kw">
              <span class="kw-l">Từ khoá cần nhớ</span>
              <span v-for="k in keywords(lesson.cards[cardIdx].body)" :key="k" class="chip" v-html="k" />
            </div>
          </article>
        </div>

        <!-- câu hỏi / trò chơi -->
        <div v-else-if="item" :key="'q' + stepIdx" class="stage" :class="{ shake: checked && !lastCorrect }">
          <p class="kicker">{{ typeLabel[item.q.type] }}<span v-if="!item.firstTry" class="again"> · làm lại</span></p>
          <h3 class="qtext" v-html="item.q.q" />
          <div v-if="item.q.code" class="vp-doc code" v-html="item.q.code" />

          <!-- chọn đáp án -->
          <div v-if="['mcq', 'tf', 'fill', 'output'].includes(item.q.type)" class="opts" :class="{ tf: item.q.type === 'tf' }">
            <button v-for="(oi, k) in item.order" :key="oi" class="opt" :data-oi="oi"
              :class="{ sel: picked === oi, right: checked && isRight(item, oi), wrong: checked && picked === oi && !isRight(item, oi) }"
              :disabled="checked" @click="pick(oi)">
              <span class="k">{{ k + 1 }}</span><span v-html="optLabel(item, oi)" />
            </button>
          </div>

          <!-- nối cặp -->
          <div v-else-if="item.q.type === 'match'" class="match">
            <div class="mcol">
              <button v-for="i in item.left" :key="'l' + i" class="mt" :data-i="i"
                :class="{ sel: mSel?.side === 'l' && mSel.i === i, done: mDone.includes(i), bad: mBad?.[0] === i }"
                :disabled="mDone.includes(i)" @click="mClick('l', i)" v-html="item.q.pairs![i][0]" />
            </div>
            <div class="mcol">
              <button v-for="i in item.right" :key="'r' + i" class="mt r" :data-i="i"
                :class="{ sel: mSel?.side === 'r' && mSel.i === i, done: mDone.includes(i), bad: mBad?.[1] === i }"
                :disabled="mDone.includes(i)" @click="mClick('r', i)" v-html="item.q.pairs![i][1]" />
            </div>
          </div>

          <!-- sắp thứ tự / ghép mảnh -->
          <div v-else class="tokens" :class="item.q.type">
            <div class="answer-line" :class="{ empty: !seq.length, ok: checked && lastCorrect, no: checked && !lastCorrect }">
              <template v-if="item.q.type === 'order'">
                <button v-for="(t, k) in seq" :key="t" class="tok placed row" :disabled="checked" @click="removeTok(k)"><span class="k">{{ k + 1 }}</span><span v-html="item.tokens![t]" /></button>
                <span v-if="!seq.length" class="ph">Chạm lần lượt các bước bên dưới theo đúng thứ tự</span>
              </template>
              <template v-else>
                <button v-for="(t, k) in seq" :key="t" class="tok placed" :class="{ mono: item.q.mono }" :disabled="checked" @click="removeTok(k)">{{ item.tokens![t] }}</button>
                <span v-if="!seq.length" class="ph">Chạm các mảnh bên dưới để ghép</span>
              </template>
            </div>
            <div class="bank" :class="{ col: item.q.type === 'order' }" :data-n="item.q.type === 'build' ? (item.q.answer as string[]).length : item.tokens!.length">
              <button v-for="t in item.bank" :key="t" class="tok" :data-t="t" :class="{ used: seq.includes(t), mono: item.q.mono, row: item.q.type === 'order' }"
                :disabled="checked || seq.includes(t)" @click="addTok(t)">
                <span v-if="item.q.type === 'order'" v-html="item.tokens![t]" /><template v-else>{{ item.tokens![t] }}</template>
              </button>
            </div>
          </div>
        </div>
      </transition>

      <!-- thanh dưới -->
      <div class="feedback" :class="{ show: step.kind === 'q' && checked, ok: lastCorrect, bad: !lastCorrect }">
        <div class="fb-in">
          <template v-if="step.kind === 'q' && checked">
            <p class="fb-title">
              <template v-if="lastCorrect">{{ item?.q.type === 'match' && mMistakes ? `Xong! (nhầm ${mMistakes} lần)` : ['Chính xác!', 'Tuyệt vời!', 'Đúng rồi!', 'Xuất sắc!'][doneQ % 4] }}</template>
              <template v-else>Chưa đúng{{ isReview ? '' : ' — mất 1 tim' }}, câu này sẽ quay lại sau</template>
            </p>
            <div v-if="!lastCorrect && item?.q.type === 'order'" class="fb-ans">Thứ tự đúng: <ol><li v-for="(t, k) in item.q.items" :key="k" v-html="t" /></ol></div>
            <div v-if="!lastCorrect && item?.q.type === 'build'" class="fb-ans">Đáp án: <code>{{ buildAnswer }}</code></div>
            <div class="vp-doc fb-ex" v-html="item?.q.explain" />
          </template>
          <button v-if="step.kind === 'card'" class="btn primary" @click="next">{{ stepIdx === 0 ? 'Bắt đầu' : 'Đã hiểu, tiếp tục' }}</button>
          <button v-else-if="item?.q.type === 'match' && !checked" class="btn" disabled>Nối hết các cặp để tiếp tục</button>
          <button v-else class="btn" :class="checked ? (lastCorrect ? 'okb' : 'badb') : 'primary'" :disabled="!checked && !canCheck" @click="checked ? next() : check()">
            {{ checked ? 'Tiếp tục' : 'Kiểm tra' }}
          </button>
        </div>
      </div>
    </div>

    <!-- ======== HẾT TIM ======== -->
    <div v-else-if="mode === 'fail'" class="session end">
      <div class="big">💔</div>
      <h2>Hết tim rồi!</h2>
      <p class="kicker" v-if="lesson">Tuần {{ lesson.week }} · Ngày {{ lesson.day }} — {{ lesson.title }}</p>
      <p class="note">Bạn đã trả lời sai 5 lần trong chặng này. Không sao — làm lại từ đầu, lần này bạn đã biết các bẫy rồi. Những câu sai đã được ghi vào mục <b>Ôn tập</b>.</p>
      <div class="sfoot">
        <button class="btn ghost" @click="mode = 'path'; nextTick(scrollToCurrent)">Về lộ trình</button>
        <button v-if="lesson" class="btn primary" @click="startLesson(lesson!)">Làm lại chặng</button>
      </div>
    </div>

    <!-- ======== KẾT QUẢ ======== -->
    <div v-else-if="mode === 'end' && result" class="session end">
      <div class="big">{{ result.review ? '🔁' : result.acc === 100 ? '🏆' : result.acc >= 80 ? '🎉' : '💪' }}</div>
      <h2>{{ result.review ? 'Xong buổi ôn tập!' : 'Hoàn thành chặng!' }}</h2>
      <p v-if="lesson" class="kicker">Tuần {{ lesson.week }} · Ngày {{ lesson.day }} — {{ lesson.title }}</p>
      <div v-if="!result.review" class="stars big-stars">{{ '★'.repeat(result.stars) }}{{ '☆'.repeat(3 - result.stars) }}</div>
      <div class="tiles">
        <div class="tile xp"><small>XP</small><b>+{{ result.xp }}</b></div>
        <div class="tile acc"><small>Chính xác</small><b>{{ result.acc }}%</b></div>
        <div class="tile st"><small>Combo</small><b>{{ result.combo }}</b></div>
        <div v-if="!result.review" class="tile hp"><small>Tim còn</small><b>{{ result.hearts }}/5</b></div>
      </div>
      <p v-if="result.streakUp" class="note">Chuỗi ngày tăng lên {{ streakN }}! Giữ nhịp mỗi ngày nhé.</p>
      <p v-if="todayXp >= s.goal" class="note">✅ Đã đạt mục tiêu hôm nay ({{ todayXp }}/{{ s.goal }} XP).</p>
      <div class="sfoot">
        <button v-if="lesson && !result.review" class="btn ghost" @click="startLesson(lesson!)">Học lại</button>
        <button class="btn primary" @click="mode = 'path'; nextTick(scrollToCurrent)">Tiếp tục</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lq { --ok: #58a700; --okbg: #d7ffb8; --bad: #ea2b2b; --badbg: #ffdfe0; --gold: #ffc800; max-width: 640px; margin: 0 auto; padding: 8px 0 40px; }
.lq.m-path { max-width: 1440px; }
.lq.m-learn, .lq.m-end, .lq.m-fail { max-width: 860px; }

/* bố cục con đường: mobile 1 cột, desktop 3 cột */
.pathgrid { display: grid; grid-template-columns: minmax(0, 1fr); }
.side { display: contents; }
.side .stats { order: -2; } .side .goal { order: -1; }
.leftnav, .tips { display: none; }
.center { min-width: 0; }
@media (min-width: 1024px) {
  .pathgrid { grid-template-columns: 260px minmax(0, 1fr) 340px; gap: 40px; align-items: start; padding: 0 24px; }
  .leftnav { display: flex; flex-direction: column; gap: 6px; position: sticky; top: calc(var(--vp-nav-height, 64px) + 16px); grid-column: 1; grid-row: 1; }
  .center { grid-column: 2; grid-row: 1; }
  .side { display: flex; flex-direction: column; gap: 16px; position: sticky; top: calc(var(--vp-nav-height, 64px) + 16px); grid-column: 3; grid-row: 1; max-height: calc(100vh - var(--vp-nav-height, 64px) - 32px); overflow: auto; }
  .side .stats { position: static; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; border: 2px solid var(--vp-c-divider); border-radius: 16px; padding: 14px; margin: 0; }
  .side .stat { justify-content: flex-start; }
  .side .goal { margin: 0; }
  .tips { display: block; font-size: 14px; }
  .tips ul { margin: 0; padding-left: 18px; line-height: 1.7; }
  .center .unit:first-of-type { margin-top: 0; }
  .nodewrap { width: 300px; }
  .node { --sz: 84px; }
  .nlabel { font-size: 14px; }
}
@media (min-width: 1024px) and (max-width: 1279px) {
  .pathgrid { grid-template-columns: minmax(0, 1fr) 300px; padding: 0 16px; }
  .leftnav { display: none; }
  .center { grid-column: 1; } .side { grid-column: 2; }
}
.navtitle { font-size: 12px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; opacity: .6; margin: 0 0 6px; }
.wk { display: flex; gap: 10px; align-items: center; text-align: left; padding: 8px 10px; border-radius: 12px; border: 2px solid transparent; }
.wk:hover { background: var(--vp-c-bg-soft); }
.wk.active { border-color: var(--u); background: color-mix(in srgb, var(--u) 10%, transparent); }
.wk .dot { flex-shrink: 0; width: 30px; height: 30px; border-radius: 50%; background: var(--u); color: #fff; font-weight: 800; display: grid; place-items: center; font-size: 14px; }
.wt { display: flex; flex-direction: column; flex: 1; min-width: 0; font-size: 13px; line-height: 1.3; }
.wt small { opacity: .6; font-size: 12px; }
.wbar { display: block; height: 6px; border-radius: 3px; background: var(--vp-c-bg-soft); margin-top: 4px; overflow: hidden; }
.wbar i { display: block; height: 100%; background: var(--u); }
kbd { border: 1px solid var(--vp-c-divider); border-bottom-width: 2px; border-radius: 4px; padding: 0 4px; font-size: 12px; }
.dark .lq { --ok: #7ad13b; --bad: #ff6b6b; --okbg: #1c2a17; --badbg: #2e1b1d; }
.dark .btn.primary, .dark .btn.okb { background: #4fae0a; border-color: #3d8a06; }
.dark .btn.badb { background: #e04848; border-color: #b83636; }
.card { border: 2px solid var(--vp-c-divider); border-radius: 16px; padding: 14px 16px; background: var(--vp-c-bg); }
.btn { min-height: 48px; padding: 0 22px; border-radius: 14px; font-weight: 800; font-size: 15px; letter-spacing: .3px; border: 2px solid var(--vp-c-divider); border-bottom-width: 4px; background: var(--vp-c-bg); transition: transform .05s; }
.btn:active:not(:disabled) { transform: translateY(2px); border-bottom-width: 2px; }
.btn:disabled { opacity: .5; cursor: not-allowed; }
.btn.primary { background: #58cc02; border-color: #58a700; color: #fff; }
.btn.review { background: #1cb0f6; border-color: #1899d6; color: #fff; }
.btn.ghost { background: transparent; }
.btn.okb { background: #58cc02; border-color: #58a700; color: #fff; }
.btn.badb { background: #ff4b4b; border-color: #ea2b2b; color: #fff; }
.hint { font-size: 13px; opacity: .7; margin: 8px 0 0; }
.center { text-align: center; }
.note { background: var(--vp-c-bg-soft); border-radius: 12px; padding: 10px 14px; font-size: 14px; }
.bar { flex: 1; height: 14px; border-radius: 7px; background: var(--vp-c-bg-soft); overflow: hidden; }
.bar i { display: block; height: 100%; border-radius: 7px; background: linear-gradient(#89e219, #58cc02); transition: width .35s; box-shadow: inset 0 -4px 0 rgba(0,0,0,.08); }

/* stats */
.stats { position: sticky; top: var(--vp-nav-height, 64px); z-index: 10; display: flex; justify-content: space-around; gap: 6px; padding: 10px 6px; background: var(--vp-c-bg); border-bottom: 2px solid var(--vp-c-divider); margin-bottom: 14px; }
.stat { display: flex; align-items: baseline; gap: 4px; font-size: 18px; }
.stat .ic { font-size: 20px; } .stat small { font-size: 12px; opacity: .65; }

/* goal */
.goal { margin-bottom: 18px; }
.goal-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; font-size: 15px; }
.goal select { min-height: 36px; border: 2px solid var(--vp-c-divider); border-radius: 10px; padding: 0 8px; background: var(--vp-c-bg); font-size: 14px; }
.week7 { display: flex; justify-content: space-between; margin: 12px 0 4px; }
.dd { display: flex; flex-direction: column; align-items: center; font-size: 18px; width: 38px; opacity: .45; }
.dd.on, .dd.fz { opacity: 1; } .dd small { font-size: 11px; }
.cta { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; }
.cta .btn { width: 100%; }

/* units & nodes */
.unit { margin: 26px 0 10px; scroll-margin-top: calc(var(--vp-nav-height, 64px) + 16px); }
.unit-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; color: #fff; border-radius: 16px; padding: 12px 16px; border-bottom: 4px solid rgba(0,0,0,.18); }
.unit-head h2 { margin: 2px 0 0; padding: 0; border: 0; font-size: 19px; line-height: 1.3; color: #fff; }
.unit-head small { font-weight: 800; opacity: .85; letter-spacing: 1px; font-size: 12px; }
.read { color: #fff !important; font-size: 13px; font-weight: 700; white-space: nowrap; border: 2px solid rgba(255,255,255,.5); border-radius: 12px; padding: 6px 10px; text-decoration: none !important; }
.u1 { --u: #58cc02; --ud: #46a302; } .u2 { --u: #1cb0f6; --ud: #1899d6; } .u3 { --u: #ce82ff; --ud: #a568cc; } .u4 { --u: #ff9600; --ud: #cc7900; }
.u5 { --u: #ff4b4b; --ud: #ea2b2b; } .u6 { --u: #2b70c9; --ud: #1f5aa6; } .u7 { --u: #00cd9c; --ud: #00a57e; } .u8 { --u: #e5a100; --ud: #b88200; }
.unit-head { background: var(--u); }
.nodes { display: flex; flex-direction: column; align-items: center; gap: 18px; padding: 52px 0 6px; }
.nodewrap { display: flex; flex-direction: column; align-items: center; width: 240px; }
.node { --sz: 72px; --face: var(--u); --edge: var(--ud); position: relative; width: var(--sz); height: var(--sz); flex: 0 0 var(--sz); padding: 0; border-radius: 50%; background: var(--face); box-shadow: 0 6px 0 var(--edge); color: #fff; display: grid; place-items: center; transition: transform .08s, box-shadow .08s; margin-bottom: 6px; }
.node .ico { width: 44%; height: 44%; display: block; filter: drop-shadow(0 1px 0 rgba(0,0,0,.15)); }
.node:hover { filter: brightness(1.05); }
.node:active { transform: translateY(4px); box-shadow: 0 2px 0 var(--edge); }
.node.done { --face: var(--gold); --edge: #e0a800; }
.node.locked { --face: #e5e5e5; --edge: #c4c4c4; color: #afafaf; }
.dark .node.locked { --face: #37464f; --edge: #27333a; color: #6b7d87; }
/* vòng sáng của chặng hiện tại: căn tâm theo mặt nút (kể cả phần bóng 6px phía dưới) */
.node.current::before { content: ''; position: absolute; inset: -9px -9px -15px; border-radius: 50%; border: 5px solid color-mix(in srgb, var(--u) 30%, transparent); pointer-events: none; animation: ring 1.8s ease-in-out infinite; }
@keyframes ring { 50% { transform: scale(1.06); opacity: .6; } }
.node.current::after { content: attr(data-tag); position: absolute; top: -40px; left: 50%; transform: translateX(-50%); background: var(--vp-c-bg); color: var(--u); border: 2px solid var(--vp-c-divider); border-radius: 10px; padding: 4px 10px; font-size: 12px; font-weight: 800; letter-spacing: .5px; white-space: nowrap; animation: bob 1.6s ease-in-out infinite; }
@keyframes bob { 50% { transform: translate(-50%, -4px); } }
.nlabel { margin-top: 12px; font-size: 14px; text-align: center; line-height: 1.35; font-weight: 600; }
.nlabel .dlabel { display: block; font-size: 11px; font-weight: 800; letter-spacing: 1px; color: var(--u); }
.locked + .nlabel { opacity: .7; }
.stars { display: block; color: var(--gold); letter-spacing: 2px; }
.skip { display: block; font-size: 11px; opacity: .55; }

/* session */
.session { min-height: 70vh; }
.shead { display: flex; align-items: center; gap: 12px; margin: 6px 0 14px; }
.x { font-size: 22px; opacity: .55; width: 40px; height: 40px; }
.combo { font-weight: 800; color: #ff9600; }
.kicker { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: .5px; opacity: .6; margin: 4px 0; }
.again { color: var(--bad); }
/* thẻ lý thuyết */
/* màu nhấn: 1 màu theo tuần, dịu lại cho đỡ chói (nhất là nền tối) */
.session { --acc: color-mix(in srgb, var(--u, #58cc02) 78%, var(--vp-c-text-1)); --acc-soft: color-mix(in srgb, var(--u, #58cc02) 12%, transparent);
  --kw-fg: #8a4b00; --kw-bg: #fff1c2; }
.dark .session { --acc: color-mix(in srgb, var(--u, #58cc02) 80%, #fff); --kw-fg: #ffd98a; --kw-bg: rgba(255, 196, 61, .14); }
.lcard { border: 1px solid var(--vp-c-divider); border-radius: 18px; padding: 22px 22px 20px; margin: 4px 0 20px; background: var(--vp-c-bg-soft); box-shadow: 0 1px 2px rgba(0,0,0,.04), 0 8px 24px rgba(0,0,0,.04); }
.lc-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; }
.lc-badge { color: var(--acc); background: var(--acc-soft); padding: 4px 10px; border-radius: 8px; }
.lc-day { color: var(--vp-c-text-3); }
.lcard h3 { margin: 14px 0 6px; font-size: 22px; line-height: 1.35; font-weight: 700; letter-spacing: -.2px; color: var(--vp-c-text-1); }
.lcard .body { color: var(--vp-c-text-2); }
.lcard .body :deep(p) { margin: 10px 0; line-height: 1.8; font-size: 16.5px; }
.lcard .body :deep(ul), .lcard .body :deep(ol) { padding-left: 0; list-style: none; margin: 12px 0; }
.lcard .body :deep(li) { position: relative; padding: 4px 0 4px 26px; margin: 6px 0; line-height: 1.75; font-size: 16.5px; }
.lcard .body :deep(ul > li)::before { content: ''; position: absolute; left: 8px; top: 15px; width: 6px; height: 6px; border-radius: 50%; background: var(--acc); }
.lcard .body :deep(ol) { counter-reset: li; }
.lcard .body :deep(ol > li)::before { counter-increment: li; content: counter(li) '.'; position: absolute; left: 2px; top: 4px; color: var(--acc); font-weight: 700; font-size: 15px; }
.lcard .body :deep(div[class*='language-']) { border-radius: 12px; margin: 14px 0 !important; }
.lcard .body :deep(table) { font-size: 14px; }
/* từ khoá: nền dạ quang phủ kín chữ (không còn vệt gạch nửa dưới), xuống dòng vẫn liền khối */
.lq :deep(.body strong), .lq :deep(.fb-ex strong) { font-weight: 650; color: var(--kw-fg); background: var(--kw-bg); padding: 1px 5px; margin: 0 1px; border-radius: 5px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.lq :deep(.body strong code), .lq :deep(.fb-ex strong code) { color: inherit; background: transparent; padding: 0; }
.lq :deep(.body :not(pre) > code), .lq :deep(.fb-ex :not(pre) > code), .lq :deep(.qtext code), .lq :deep(.opt code) { color: var(--vp-c-text-1); background: var(--vp-c-default-soft); padding: 2px 6px; border-radius: 6px; font-size: .86em; font-weight: 500; }
.kw { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--vp-c-divider); }
.kw-l { font-size: 12px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; color: var(--vp-c-text-3); margin-right: 4px; }
.chip { font-size: 14px; font-weight: 600; color: var(--kw-fg); background: var(--kw-bg); border-radius: 8px; padding: 4px 10px; line-height: 1.4; }
.chip :deep(code) { font-size: 13px; color: inherit; background: transparent; padding: 0; }
.flip-enter-active, .flip-leave-active { transition: opacity .15s, transform .15s; }
.flip-enter-from { opacity: 0; transform: translateX(12px); } .flip-leave-to { opacity: 0; transform: translateX(-12px); }
.sfoot { display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap; }
.sfoot .btn.primary { flex: 1; max-width: 320px; }
.qtext { font-size: 20px; line-height: 1.5; margin: 6px 0 14px; font-weight: 700; }
.code :deep(div[class*='language-']) { margin: 8px 0 16px !important; border-radius: 12px; }
.code :deep(pre) { font-size: 14px; }
.opts { display: grid; gap: 10px; margin-bottom: 190px; }
.opts.tf { grid-template-columns: 1fr 1fr; }
.opt { display: flex; gap: 12px; align-items: center; text-align: left; min-height: 56px; padding: 10px 14px; border: 2px solid var(--vp-c-divider); border-bottom-width: 4px; border-radius: 14px; font-size: 16px; line-height: 1.4; background: var(--vp-c-bg); }
.opt .k { flex-shrink: 0; width: 26px; height: 26px; border: 2px solid var(--vp-c-divider); border-radius: 8px; display: grid; place-items: center; font-size: 13px; font-weight: 700; opacity: .7; }
.opt:hover:not(:disabled) { background: var(--vp-c-bg-soft); }
.opt.sel { border-color: #84d8ff; background: #ddf4ff; }
.dark .opt.sel { background: rgba(28,176,246,.12); }
.dark .opt.right { background: rgba(88,204,2,.14); }
.dark .opt.wrong { background: rgba(255,75,75,.14); }
.opt.right { border-color: var(--ok); background: var(--okbg); }
.opt.wrong { border-color: var(--bad); background: var(--badbg); }
.opt :deep(code) { font-size: 14px; }
.feedback { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; border-top: 2px solid var(--vp-c-divider); background: var(--vp-c-bg); padding: 14px 16px calc(14px + env(safe-area-inset-bottom)); }
.feedback.show.ok { background: var(--okbg); border-color: transparent; }
.feedback.show.bad { background: var(--badbg); border-color: transparent; }
.fb-in { max-width: 640px; margin: 0 auto; display: flex; flex-direction: column; gap: 6px; }
.fb-in .btn { width: 100%; }
.fb-title { margin: 0; font-weight: 800; font-size: 18px; }
.ok .fb-title { color: var(--ok); } .bad .fb-title { color: var(--bad); }
.fb-ex { max-height: 32vh; overflow: auto; font-size: 15px; }
.fb-ex :deep(p) { margin: 4px 0; }

/* end */
.end { text-align: center; padding-top: 20px; }
.end .big { font-size: 72px; line-height: 1.2; height: 90px; }
.end h2 { border: 0; margin: 8px 0; padding: 0; font-size: 26px; font-weight: 800; }
.big-stars { font-size: 40px; color: var(--gold); letter-spacing: 6px; }
.tiles { display: flex; gap: 10px; justify-content: center; margin: 18px 0; }
.tile { width: 120px; border-radius: 14px; border: 2px solid; overflow: hidden; }
.tile small { display: block; color: #fff; font-weight: 800; font-size: 12px; padding: 4px; text-transform: uppercase; }
.tile b { display: block; font-size: 22px; padding: 10px 0; }
.tile.xp { border-color: var(--gold); } .tile.xp small { background: var(--gold); }
.tile.acc { border-color: #58cc02; } .tile.acc small { background: #58cc02; }
.tile.st { border-color: #ff9600; } .tile.st small { background: #ff9600; }
.end .sfoot { justify-content: center; margin-top: 20px; }
@media (min-width: 1024px) {
  .lcard { padding: 30px 36px 26px; }
  .lcard h3 { font-size: 25px; }
  .lcard .body :deep(p) { font-size: 17.5px; }
  .lcard .body :deep(li) { font-size: 17px; }
  .qtext { font-size: 24px; margin-top: 24px; }
  .opt { min-height: 72px; font-size: 17px; }
  .session { padding-top: 16px; }
  .opts:not(.tf) { grid-template-columns: 1fr 1fr; }
  .fb-in { max-width: 860px; flex-direction: row; flex-wrap: wrap; align-items: center; }
  .fb-in .fb-title, .fb-in .fb-ex { flex-basis: 100%; }
  .fb-in .btn { width: auto; min-width: 200px; margin-left: auto; }
}
@media (max-width: 480px) {
  .skipq { order: 3; flex-basis: 100%; }
  .lcard h3 { font-size: 20px; }
  .nodewrap { width: 200px; }
  .qtext { font-size: 18px; }
  .tile { width: 31%; }
}

/* ===== phiên học xen kẽ ===== */
.play { padding-bottom: 150px; }
.stage { min-height: 50vh; }
.shead .hearts { display: inline-flex; align-items: center; gap: 4px; color: #ff4b4b; font-weight: 800; font-size: 17px; }
.shead .hearts svg { width: 24px; height: 24px; }
.shead .hearts.hit svg { animation: hit .5s; }
@keyframes hit { 30% { transform: scale(1.35); } 60% { transform: scale(.85); } }
.snd { width: 34px; height: 34px; border-radius: 10px; color: var(--vp-c-text-3); display: grid; place-items: center; }
.snd:hover { background: var(--vp-c-default-soft); color: var(--vp-c-text-1); }
.snd svg { width: 22px; height: 22px; }
.toast { position: fixed; top: 84px; left: 50%; transform: translateX(-50%); z-index: 50; background: #ff9600; color: #fff; font-weight: 800; padding: 10px 20px; border-radius: 999px; box-shadow: 0 6px 20px rgba(255,150,0,.35); }
.pop-enter-active, .pop-leave-active { transition: all .25s; }
.pop-enter-from, .pop-leave-to { opacity: 0; transform: translate(-50%, -12px) scale(.9); }
.shake { animation: shake .4s; }
@keyframes shake { 20%, 60% { transform: translateX(-6px); } 40%, 80% { transform: translateX(6px); } }
/* nối cặp */
.match { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); gap: 12px; margin-top: 8px; }
.mcol { display: flex; flex-direction: column; gap: 10px; }
.mt { min-height: 56px; padding: 10px 14px; border: 2px solid var(--vp-c-divider); border-bottom-width: 4px; border-radius: 14px; background: var(--vp-c-bg); font-size: 15.5px; font-weight: 600; line-height: 1.35; text-align: center; transition: all .12s; }
.mt.r { font-weight: 500; text-align: left; font-size: 15px; }
.mt:hover:not(:disabled) { background: var(--vp-c-default-soft); }
.mt.sel { border-color: #1cb0f6; background: rgba(28,176,246,.1); color: var(--vp-c-text-1); }
.mt.done { opacity: .35; border-color: var(--ok, #58cc02); background: transparent; transform: scale(.97); }
.mt.bad { border-color: #ff4b4b; background: rgba(255,75,75,.1); animation: shake .35s; }
/* sắp thứ tự / ghép mảnh */
.tokens { margin-top: 8px; }
.answer-line { min-height: 64px; display: flex; flex-wrap: wrap; align-content: flex-start; gap: 8px; padding: 12px 0; border-bottom: 2px solid var(--vp-c-divider); background-image: repeating-linear-gradient(transparent 0 55px, var(--vp-c-divider) 55px 57px); }
.order .answer-line { flex-direction: column; background: none; border: 2px dashed var(--vp-c-divider); border-radius: 14px; padding: 10px; }
.answer-line.ok { border-color: var(--ok, #58cc02); }
.answer-line.no { border-color: #ff4b4b; }
.answer-line .ph { color: var(--vp-c-text-3); font-size: 14px; align-self: center; padding: 8px; }
.bank { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 22px; }
.bank.col { flex-direction: column; }
.tok { padding: 9px 14px; border: 2px solid var(--vp-c-divider); border-bottom-width: 4px; border-radius: 12px; background: var(--vp-c-bg); font-size: 16px; font-weight: 600; line-height: 1.3; transition: transform .08s; }
.tok:hover:not(:disabled) { background: var(--vp-c-default-soft); }
.tok:active:not(:disabled) { transform: translateY(2px); border-bottom-width: 2px; }
.tok.mono { font-family: var(--vp-font-family-mono); font-size: 14.5px; font-weight: 500; }
.tok.used { color: transparent; background: var(--vp-c-default-soft); border-color: transparent; }
.tok.used :deep(*) { visibility: hidden; }
.tok.row { display: flex; gap: 10px; align-items: center; width: 100%; text-align: left; font-weight: 500; font-size: 15px; }
.tok.row .k { flex-shrink: 0; width: 24px; height: 24px; border-radius: 50%; background: var(--acc-soft); color: var(--acc); display: grid; place-items: center; font-size: 12px; font-weight: 800; }
.tok :deep(code) { font-size: .9em; }
.fb-ans { font-size: 14.5px; margin: 4px 0 8px; }
.fb-ans ol { margin: 6px 0 0; padding-left: 22px; }
.fb-ans code { font-size: 14px; }
.tile.hp b { color: #ff4b4b; }
@media (max-width: 480px) {
  .match { grid-template-columns: 1fr 1fr; gap: 8px; }
  .mt, .mt.r { font-size: 13.5px; padding: 8px 8px; min-height: 52px; }
  .tok { font-size: 15px; padding: 8px 11px; }
}
</style>
