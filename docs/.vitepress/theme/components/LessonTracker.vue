<script setup lang="ts">
/**
 * Tự động theo dõi việc đọc bài học từng ngày (trang /weeks/week-N-day-D).
 * Mỗi việc trong checklist = 1 phần "## 1. / 2. / 3." của bài.
 * Một phần được tính XONG khi: đã cuộn tới cuối phần VÀ đã đọc đủ thời gian tối thiểu
 * (ước từ số chữ của phần, ~300 từ/phút, kẹp 30 giây – 6 phút).
 * Thời gian chỉ được cộng khi tab đang hiển thị, phần đó nằm giữa màn hình và người học
 * có thao tác (cuộn/chạm/phím/chuột) trong 90 giây gần nhất.
 */
import { ref, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vitepress'
import { autoComplete, loadRead, saveRead, loadTasks, saveLast, loadLast, type ReadState } from '../store'

const route = useRoute()
interface Sec { id: string; title: string; els: HTMLElement[]; end: HTMLElement; need: number }
const secs = ref<Sec[]>([])
const active = ref<string | null>(null)
const pcts = ref<Record<string, number>>({})
const toast = ref('')
const resume = ref<number | null>(null)
let read: ReadState = {}
let lastAct = Date.now()
let ticks = 0
// chỉ dùng khi kiểm thử tự động: tua nhanh thời gian đọc
const speed = typeof localStorage !== 'undefined' ? Number(localStorage.getItem('senior-net:debug-speed')) || 1 : 1
let timer: number | undefined
let endObs: IntersectionObserver | undefined
let midObs: IntersectionObserver | undefined
const visible = new Set<string>()
const isLesson = () => /\/weeks\/week-\d+-day-\d+/.test(route.path)
const WPM = 300, MIN_S = 30, MAX_S = 360
const words = (el: HTMLElement) => (el.innerText || '').split(/\s+/).filter(Boolean).length
const isSecHead = (el: Element) => el.tagName === 'H2' && /^(\d\.\s|Tự kiểm tra|Nhớ nhanh)/.test((el.textContent || '').trim())

function setup() {
  teardown()
  if (!isLesson()) return
  const doc = document.querySelector('.vp-doc')
  if (!doc) return
  const ids = [...doc.querySelectorAll<HTMLElement>('[data-task]')].map(e => e.dataset.task!)
  const h2s = [...doc.querySelectorAll<HTMLElement>('h2')]
  const list: Sec[] = []
  ;[1, 2, 3].forEach((k, i) => {
    const h = h2s.find(x => new RegExp(`^${k}\\.\\s`).test((x.textContent || '').trim()))
    if (!h || !ids[i]) return
    const els: HTMLElement[] = [h]
    let n = h.nextElementSibling as HTMLElement | null
    while (n && !isSecHead(n)) { els.push(n); n = n.nextElementSibling as HTMLElement | null }
    const wc = els.reduce((s, e) => s + words(e), 0)
    const need = Math.round(Math.min(MAX_S, Math.max(MIN_S, (wc / WPM) * 60)))
    const title = (h.textContent || '').replace(/^\d\.\s*/, '').replace(/\u200b|Permalink to.*$/g, '').trim()
    list.push({ id: ids[i], title, els, end: els[els.length - 1], need })
  })
  if (!list.length) return
  secs.value = list
  read = loadRead()

  endObs = new IntersectionObserver(es => {
    for (const e of es) if (e.isIntersecting) {
      const sid = (e.target as HTMLElement).dataset.sec!
      read[sid] = { ...(read[sid] || { t: 0 }), end: true }; saveRead(read); check(); render()
    }
  })
  midObs = new IntersectionObserver(es => {
    for (const e of es) {
      const sid = (e.target as HTMLElement).dataset.sec!
      if (e.isIntersecting) visible.add(sid); else visible.delete(sid)
    }
  }, { rootMargin: '-40% 0px -40% 0px' })
  list.forEach(s => { s.els.forEach(el => { el.dataset.sec = s.id; midObs!.observe(el) }); endObs!.observe(s.end) })

  timer = window.setInterval(tick, 1000)
  render()
  const last = loadLast()
  if (last && last.path === route.path && last.scroll > 600 && window.scrollY < 200) resume.value = last.scroll
}

function teardown() {
  endObs?.disconnect(); midObs?.disconnect(); endObs = midObs = undefined; visible.clear()
  if (timer) clearInterval(timer); timer = undefined
  secs.value = []; active.value = null; resume.value = null
}

function tick() {
  if (document.hidden || Date.now() - lastAct > 90_000 / speed) { active.value = null; return }
  const cur = secs.value.find(s => visible.has(s.id))
  active.value = cur?.id ?? null
  if (cur) {
    const r = read[cur.id] || { t: 0 }
    if (r.t < cur.need) { r.t = Math.min(cur.need, r.t + speed); read[cur.id] = r }
    check()
  }
  if (++ticks % 5 === 0) {
    saveRead(read)
    saveLast({ path: route.path, title: document.title.replace(/\s*\|.*$/, ''), scroll: Math.round(window.scrollY), at: Date.now() })
  }
  render()
}

function check() {
  for (const s of secs.value) {
    const r = read[s.id]
    if (r?.end && r.t >= s.need && autoComplete(s.id)) {
      saveRead(read)
      toast.value = `✅ Đã tự đánh dấu xong: ${s.title}`
      setTimeout(() => (toast.value = ''), 4000)
    }
  }
}

function render() {
  const done = loadTasks(); const out: Record<string, number> = {}
  for (const s of secs.value) {
    const r = read[s.id] || { t: 0 }
    out[s.id] = done[s.id] ? 100 : Math.min(99, Math.round(Math.min(r.t / s.need, 1) * 85 + (r.end ? 15 : 0)))
    const m = document.querySelector<HTMLElement>(`.vp-doc [data-meter="${s.id}"]`)
    if (m) m.textContent = done[s.id] ? '✓ xong' : `đã đọc ${out[s.id]}%`
  }
  pcts.value = out
}

const goto = (s: Sec) => s.els[0].scrollIntoView({ behavior: 'smooth', block: 'start' })
function doResume() { if (resume.value != null) window.scrollTo({ top: resume.value, behavior: 'smooth' }); resume.value = null }
const act = () => { lastAct = Date.now() }
const EVS = ['scroll', 'pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel']

onMounted(() => {
  EVS.forEach(ev => window.addEventListener(ev, act, { passive: true }))
  window.addEventListener('senior-net:tasks', render)
  nextTick(() => setTimeout(setup, 300))
})
onUnmounted(() => {
  EVS.forEach(ev => window.removeEventListener(ev, act))
  window.removeEventListener('senior-net:tasks', render)
  saveRead(read); teardown()
})
watch(() => route.path, () => { saveRead(read); nextTick(() => setTimeout(setup, 300)) })
</script>

<template>
  <div v-if="secs.length" class="lt">
    <div v-if="resume != null" class="resume">
      Bạn đang đọc dở bài này. <button @click="doResume">Đọc tiếp chỗ cũ ↓</button>
      <button class="x" aria-label="Đóng" @click="resume = null">✕</button>
    </div>
    <div class="pill" title="Tiến độ đọc bài hôm nay — tự cập nhật khi bạn đọc">
      <button v-for="(s, i) in secs" :key="s.id" class="seg" :class="{ on: active === s.id, done: pcts[s.id] === 100 }" :aria-label="`Phần ${i + 1}: ${s.title}`" @click="goto(s)">
        <span class="n">{{ i + 1 }}</span>
        <span class="bar"><i :style="{ width: (pcts[s.id] || 0) + '%' }" /></span>
      </button>
      <span class="lbl">{{ secs.filter(s => pcts[s.id] === 100).length }}/{{ secs.length }}</span>
    </div>
    <transition name="f"><div v-if="toast" class="toast">{{ toast }}</div></transition>
  </div>
</template>

<style scoped>
.pill { position: fixed; right: 16px; bottom: 16px; z-index: 30; display: flex; gap: 4px; align-items: center; padding: 6px 10px; border-radius: 999px; background: var(--vp-c-bg); border: 1px solid var(--vp-c-divider); box-shadow: 0 6px 24px rgba(0,0,0,.12); }
.seg { display: flex; align-items: center; gap: 4px; min-height: 36px; padding: 0 6px; border-radius: 999px; }
.seg.on { background: var(--vp-c-bg-soft); }
.n { font-size: 12px; font-weight: 700; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; background: var(--vp-c-bg-soft); }
.seg.done .n { background: #2e9d5b; color: #fff; }
.bar { width: 34px; height: 6px; border-radius: 3px; background: var(--vp-c-bg-soft); overflow: hidden; }
.bar i { display: block; height: 100%; background: linear-gradient(90deg, #512bd4, #00a2ed); transition: width .4s; }
.seg.done .bar i { background: #2e9d5b; }
.lbl { font-size: 12px; font-weight: 600; padding: 0 4px; }
.toast { position: fixed; left: 50%; transform: translateX(-50%); bottom: 76px; z-index: 31; background: #2e9d5b; color: #fff; padding: 10px 16px; border-radius: 10px; font-size: 14px; box-shadow: 0 6px 24px rgba(0,0,0,.2); max-width: 90vw; }
.resume { position: fixed; left: 50%; transform: translateX(-50%); top: 76px; z-index: 31; background: var(--vp-c-bg); border: 1px solid var(--vp-c-brand-1); padding: 6px 12px; border-radius: 10px; font-size: 14px; display: flex; gap: 8px; align-items: center; box-shadow: 0 6px 24px rgba(0,0,0,.15); max-width: 92vw; }
.resume button { color: var(--vp-c-brand-1); font-weight: 600; min-height: 36px; }
.resume .x { color: inherit; opacity: .6; min-width: 32px; }
.f-enter-active, .f-leave-active { transition: opacity .3s; } .f-enter-from, .f-leave-to { opacity: 0; }
@media (max-width: 640px) { .pill { right: 50%; transform: translateX(50%); bottom: 12px; } }
</style>
