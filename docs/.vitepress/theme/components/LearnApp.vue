<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { withBase } from 'vitepress'
import type { LWeek, LDay, LQ } from '../../data/learn.data'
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

// ---------- phiên học ----------
type Mode = 'path' | 'cards' | 'quiz' | 'end'
const mode = ref<Mode>('path')
const lesson = ref<LDay | null>(null)
const isReview = ref(false)
const cardIdx = ref(0)
interface Item { q: LQ; order: number[]; firstTry: boolean }
const queue = ref<Item[]>([])
const total = ref(0)
const correctFirst = ref(0)
const finished = ref(0)
const picked = ref<number | null>(null)
const checked = ref(false)
const lastCorrect = ref(false)
const combo = ref(0)
const result = ref<{ xp: number; stars: number; acc: number; streakUp: boolean; review: boolean } | null>(null)
const item = computed(() => queue.value[0])
const frozeMsg = ref('')

const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]] } return b }
function makeItem(q: LQ): Item {
  const n = q.type === 'tf' ? 2 : q.options!.length
  return { q, order: q.type === 'tf' ? [0, 1] : shuffle([...Array(n).keys()]), firstTry: true }
}
const optLabel = (it: Item, i: number) => it.q.type === 'tf' ? (i === 0 ? 'Đúng' : 'Sai') : it.q.options![i]
const isRight = (it: Item, i: number) => it.q.type === 'tf' ? (i === 0) === it.q.answer : i === it.q.answer
const typeLabel: Record<string, string> = { mcq: 'Chọn đáp án đúng', tf: 'Đúng hay sai?', fill: 'Điền vào chỗ trống', output: 'Đoạn code in ra gì?' }

function top() { window.scrollTo({ top: 0 }) }
function startLesson(d: LDay) {
  if (!unlocked(d)) return
  lesson.value = d; isReview.value = false; cardIdx.value = 0; mode.value = d.cards.length ? 'cards' : 'quiz'
  beginQuiz(d.questions); top()
}
function beginQuiz(qs: LQ[]) {
  queue.value = qs.map(makeItem); total.value = qs.length; correctFirst.value = 0; finished.value = 0
  picked.value = null; checked.value = false; combo.value = 0
}
function startReview() {
  let ids = due.value.slice(0, 10)
  if (!ids.length) { // không có câu đến hạn: lấy câu hay sai nhất trong các chặng đã học
    ids = Object.entries(s.value.q).filter(([id]) => qIndex.value.has(id)).sort((a, b) => b[1].wrong - a[1].wrong || a[1].box - b[1].box).slice(0, 10).map(([id]) => id)
  }
  if (!ids.length) return
  lesson.value = null; isReview.value = true; mode.value = 'quiz'
  beginQuiz(shuffle(ids).map(id => qIndex.value.get(id)!.q)); top()
}
function skipTo(d: LDay) {
  if (!confirm(`Nhảy cóc tới "${d.title}"? Các chặng trước vẫn học lại được bất cứ lúc nào.`)) return
  s.value.skip[d.key] = true; persist(); startLesson(d)
}

function pick(i: number) { if (!checked.value) picked.value = i }
function check() {
  const it = item.value; if (!it || picked.value === null) return
  checked.value = true
  lastCorrect.value = isRight(it, picked.value)
  grade(s.value, it.q.id, lastCorrect.value)
  if (lastCorrect.value) { combo.value++; if (it.firstTry) correctFirst.value++ } else combo.value = 0
  persist()
}
function next() {
  const it = queue.value.shift()!
  if (!lastCorrect.value) { it.firstTry = false; it.order = it.q.type === 'tf' ? [0, 1] : shuffle(it.order); queue.value.push(it) } // sai thì làm lại ở cuối
  else finished.value++
  picked.value = null; checked.value = false
  if (!queue.value.length) finish()
  else nextTick(() => document.querySelector('.lq-quiz')?.scrollIntoView({ block: 'start' }))
}
function finish() {
  const before = streakN.value
  const acc = Math.round(correctFirst.value / total.value * 100)
  let xp: number
  if (isReview.value) xp = 5 + correctFirst.value
  else {
    xp = xpForLesson(correctFirst.value, total.value)
    const st = starsFor(correctFirst.value, total.value)
    const prev = s.value.done[lesson.value!.key]
    if (prev) xp = Math.ceil(xp / 2) // học lại: nửa XP
    s.value.done[lesson.value!.key] = { stars: Math.max(st, prev?.stars || 0), best: Math.max(acc, prev?.best || 0), at: Date.now() }
  }
  addXp(s.value, xp); persist()
  result.value = { xp, stars: isReview.value ? 0 : starsFor(correctFirst.value, total.value), acc, streakUp: streakN.value > before, review: isReview.value }
  mode.value = 'end'; top()
}
function quit() { if (mode.value === 'end' || confirm('Thoát bài? Tiến độ của bài này sẽ không được lưu.')) { mode.value = 'path'; nextTick(scrollToCurrent) } }
function scrollToCurrent() { document.querySelector('.node.current')?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }
function setGoal(g: number) { s.value.goal = g; persist() }

function onKey(e: KeyboardEvent) {
  if (mode.value === 'cards') { if (e.key === 'Enter' || e.key === 'ArrowRight') nextCard(); if (e.key === 'ArrowLeft' && cardIdx.value) cardIdx.value-- }
  if (mode.value !== 'quiz' || !item.value) return
  const n = item.value.order.length
  if (!checked.value && /^[1-4]$/.test(e.key) && +e.key <= n) pick(item.value.order[+e.key - 1])
  if (e.key === 'Enter') { e.preventDefault(); checked.value ? next() : check() }
}
function nextCard() { if (lesson.value && cardIdx.value < lesson.value.cards.length - 1) { cardIdx.value++; top() } else { mode.value = 'quiz'; top() } }

onMounted(() => {
  s.value = load()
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
const pct = computed(() => total.value ? Math.round(finished.value / total.value * 100) : 0)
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
          <li>Mỗi chặng: đọc thẻ ngắn → 10 câu hỏi (5–10 phút).</li>
          <li>Câu sai được hỏi lại cuối bài và trong mục <b>Ôn tập</b>.</li>
          <li>Phím tắt: <kbd>1</kbd>–<kbd>4</kbd> chọn đáp án, <kbd>Enter</kbd> kiểm tra / tiếp tục, <kbd>←</kbd> <kbd>→</kbd> lật thẻ.</li>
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

    <!-- ======== THẺ LÝ THUYẾT ======== -->
    <div v-else-if="mode === 'cards' && lesson" class="session cards-mode" :class="'u' + lesson.week">
      <div class="shead">
        <button class="x" aria-label="Thoát" @click="quit">✕</button>
        <div class="segs" aria-hidden="true">
          <i v-for="(c, i) in lesson.cards" :key="i" :class="{ on: i <= cardIdx }" />
          <i class="quiz" />
        </div>
      </div>
      <div class="cards-grid">
        <aside class="toc">
          <p class="navtitle">Tuần {{ lesson.week }} · Ngày {{ lesson.day }}</p>
          <h4>{{ lesson.title }}</h4>
          <button v-for="(c, i) in lesson.cards" :key="i" class="tocitem" :class="{ on: i === cardIdx, seen: i < cardIdx }" @click="cardIdx = i">
            <span class="n">{{ i + 1 }}</span><span v-html="c.title" />
          </button>
          <div class="tocitem quizitem"><span class="n">?</span>10 câu hỏi</div>
        </aside>
        <div class="cardcol">
          <transition name="flip" mode="out-in">
            <article :key="cardIdx" class="lcard">
              <div class="lc-top">
                <span class="lc-badge">{{ isSummary(lesson.cards[cardIdx].title) ? 'Nhớ nhanh' : `Thẻ ${cardIdx + 1}/${lesson.cards.length}` }}</span>
                <span class="lc-day">Tuần {{ lesson.week }} · Ngày {{ lesson.day }}</span>
              </div>
              <h3 v-html="lesson.cards[cardIdx].title" />
              <div class="vp-doc body" v-html="lesson.cards[cardIdx].body" />
              <div v-if="keywords(lesson.cards[cardIdx].body).length" class="kw">
                <span class="kw-l">Từ khoá cần nhớ</span>
                <span v-for="k in keywords(lesson.cards[cardIdx].body)" :key="k" class="chip" v-html="k" />
              </div>
            </article>
          </transition>
          <div class="sfoot">
            <button v-if="cardIdx" class="btn ghost" @click="cardIdx--">← Trước</button>
            <button class="btn ghost skipq" @click="mode = 'quiz'; top()">Bỏ qua, làm câu hỏi</button>
            <button class="btn primary" @click="nextCard">{{ cardIdx < lesson.cards.length - 1 ? 'Tiếp →' : 'Làm 10 câu hỏi →' }}</button>
          </div>
          <p v-if="lesson.week <= 7" class="hint center"><a :href="withBase(`/weeks/week-${lesson.week}-day-${lesson.day}`)" target="_blank">Đọc bài đầy đủ của ngày này ↗</a></p>
        </div>
      </div>
    </div>

    <!-- ======== CÂU HỎI ======== -->
    <div v-else-if="mode === 'quiz' && item" class="session lq-quiz" :class="'u' + (lesson?.week || 1)">
      <div class="shead">
        <button class="x" aria-label="Thoát" @click="quit">✕</button>
        <div class="bar"><i :style="{ width: pct + '%' }" /></div>
        <span v-if="combo >= 3" class="combo">🔥 {{ combo }}</span>
      </div>
      <p class="kicker">{{ isReview ? 'Ôn tập' : typeLabel[item.q.type] }}<span v-if="!item.firstTry" class="again"> · làm lại câu sai</span></p>
      <h3 class="qtext" v-html="item.q.q" />
      <div v-if="item.q.code" class="vp-doc code" v-html="item.q.code" />
      <div class="opts" :class="{ tf: item.q.type === 'tf' }">
        <button v-for="(oi, k) in item.order" :key="oi" class="opt"
          :class="{ sel: picked === oi, right: checked && isRight(item, oi), wrong: checked && picked === oi && !isRight(item, oi) }"
          :disabled="checked" @click="pick(oi)">
          <span class="k">{{ k + 1 }}</span><span v-html="optLabel(item, oi)" />
        </button>
      </div>
      <div class="feedback" :class="{ show: checked, ok: lastCorrect, bad: !lastCorrect }">
        <div class="fb-in">
          <template v-if="checked">
            <p class="fb-title">{{ lastCorrect ? ['Chính xác!', 'Tuyệt vời!', 'Đúng rồi!'][finished % 3] : 'Chưa đúng — câu này sẽ hỏi lại cuối bài' }}</p>
            <div class="vp-doc fb-ex" v-html="item.q.explain" />
          </template>
          <button class="btn" :class="checked ? (lastCorrect ? 'okb' : 'badb') : 'primary'" :disabled="picked === null" @click="checked ? next() : check()">
            {{ checked ? 'Tiếp tục' : 'Kiểm tra' }}
          </button>
        </div>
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
        <div class="tile st"><small>Chuỗi</small><b>🔥 {{ streakN }}</b></div>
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
.lq.m-cards, .lq.m-quiz, .lq.m-end { max-width: 860px; }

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
.segs { flex: 1; display: flex; gap: 6px; }
.segs i { flex: 1; height: 8px; border-radius: 4px; background: var(--vp-c-default-soft); transition: background .3s; }
.segs i.on { background: var(--acc); }
.segs i.quiz { flex: 2; opacity: .5; }
.cards-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 32px; }
.toc { display: none; }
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
.toc .navtitle { color: var(--vp-c-text-3); opacity: 1; }
.toc h4 { margin: 0 0 14px; font-size: 18px; line-height: 1.35; font-weight: 700; }
.tocitem { position: relative; display: flex; gap: 12px; align-items: flex-start; width: 100%; text-align: left; padding: 9px 12px; border-radius: 10px; font-size: 14.5px; line-height: 1.45; color: var(--vp-c-text-2); }
.tocitem:hover { background: var(--vp-c-default-soft); }
.tocitem .n { flex-shrink: 0; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 700; color: var(--vp-c-text-3); background: var(--vp-c-default-soft); }
.tocitem.seen .n { background: var(--acc-soft); color: var(--acc); }
.tocitem.on { background: var(--acc-soft); color: var(--vp-c-text-1); font-weight: 600; }
.tocitem.on::before { content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: 2px; background: var(--acc); }
.tocitem.on .n { background: var(--acc); color: var(--vp-c-bg); }
.quizitem { opacity: .55; cursor: default; }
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
  .lq.m-cards { max-width: 1160px; }
  .cards-grid { grid-template-columns: 260px minmax(0, 1fr); }
  .toc { display: block; position: sticky; top: calc(var(--vp-nav-height, 64px) + 16px); align-self: start; }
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
</style>
