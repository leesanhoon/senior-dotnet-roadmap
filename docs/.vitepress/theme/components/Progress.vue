<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { loadTasks, STORE_KEYS } from '../store'
import { taskCounts } from '../../data/tasks'

const tasks = ref<Record<string, boolean>>({})
const refresh = () => { tasks.value = loadTasks() }
onMounted(() => { refresh(); window.addEventListener('senior-net:tasks', refresh); window.addEventListener('storage', refresh) })
onUnmounted(() => { window.removeEventListener('senior-net:tasks', refresh); window.removeEventListener('storage', refresh) })

const weeks = computed(() => Object.entries(taskCounts).map(([w, total]) => {
  const done = Object.keys(tasks.value).filter(k => k.startsWith(`w${w}-`)).length
  return { w, total, done, pct: Math.round((done / total) * 100) }
}))
const total = computed(() => weeks.value.reduce((s, x) => s + x.total, 0))
const done = computed(() => weeks.value.reduce((s, x) => s + x.done, 0))

function exportData() {
  const data: Record<string, unknown> = {}
  for (const k of STORE_KEYS) data[k] = JSON.parse(localStorage.getItem(k) || 'null')
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'senior-net-progress.json'; a.click()
}
function importData(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return
  f.text().then(t => {
    const d = JSON.parse(t)
    if (d.tasks) { d['senior-net:tasks'] = d.tasks; d['senior-net:cards'] = d.cards } // định dạng file cũ
    for (const k of STORE_KEYS) if (d[k] != null) localStorage.setItem(k, JSON.stringify(d[k]))
    refresh(); alert('Đã nhập tiến độ.')
  })
}
function reset() {
  if (!confirm('Xoá toàn bộ tiến độ (checklist + thời gian đọc)?')) return
  for (const k of STORE_KEYS) if (k !== 'senior-net:cards') localStorage.removeItem(k)
  refresh()
}
</script>

<template>
  <div class="progress">
    <div class="overall">
      <strong>Tổng: {{ done }}/{{ total }} việc ({{ total ? Math.round(done / total * 100) : 0 }}%)</strong>
      <div class="bar"><div :style="{ width: (total ? done / total * 100 : 0) + '%' }" /></div>
    </div>
    <div v-for="x in weeks" :key="x.w" class="row">
      <a :href="`./weeks/week-${x.w}`">Tuần {{ x.w }}</a>
      <div class="bar small"><div :style="{ width: x.pct + '%' }" /></div>
      <span>{{ x.done }}/{{ x.total }}</span>
    </div>
    <div class="actions">
      <button @click="exportData">Xuất tiến độ (.json)</button>
      <label class="btn">Nhập tiến độ<input type="file" accept=".json" hidden @change="importData" /></label>
      <button @click="reset">Xoá tiến độ</button>
    </div>
    <p class="note">Tiến độ lưu trong trình duyệt (localStorage). Đổi máy thì dùng Xuất/Nhập.</p>
  </div>
</template>

<style scoped>
.progress { border: 1px solid var(--vp-c-divider); border-radius: 10px; padding: 16px 20px; margin: 16px 0; }
.bar { height: 12px; background: var(--vp-c-bg-soft); border-radius: 6px; overflow: hidden; margin: 8px 0 16px; }
.bar > div { height: 100%; background: linear-gradient(90deg, #512bd4, #00a2ed); transition: width .3s; }
.row { display: grid; grid-template-columns: 70px 1fr 50px; gap: 12px; align-items: center; }
.bar.small { height: 8px; margin: 6px 0; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
button, .btn { min-height: 40px; border: 1px solid var(--vp-c-divider); border-radius: 6px; padding: 4px 12px; font-size: 14px; cursor: pointer; background: var(--vp-c-bg-soft); }
.note { font-size: 13px; opacity: .7; margin: 10px 0 0; }
</style>
