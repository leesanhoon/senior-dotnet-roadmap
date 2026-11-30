<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { withBase } from 'vitepress'
import { loadLast, loadTasks, type LastLesson } from '../store'
import { taskCounts } from '../../data/tasks'

const last = ref<LastLesson | null>(null)
const next = ref<{ path: string; label: string } | null>(null)
onMounted(() => {
  const done = loadTasks()
  const l = loadLast()
  // bài gần nhất đã xong hết 3 việc → không mời "tiếp tục" nữa, chỉ gợi ý bài kế
  const m = l?.path.match(/week-(\d+)-day-(\d+)/)
  const lastDone = m && [1, 2, 3].every(k => done[`w${m[1]}-${(+m[2] - 1) * 3 + k}`])
  last.value = lastDone ? null : l
  for (const w of Object.keys(taskCounts)) {
    for (let d = 1; d <= 7; d++) {
      const ids = [1, 2, 3].map(k => `w${w}-${(d - 1) * 3 + k}`)
      if (ids.some(i => !done[i])) { next.value = { path: `/weeks/week-${w}-day-${d}`, label: `Tuần ${w} · Ngày ${d}` }; return }
    }
  }
})
</script>

<template>
  <div v-if="last || next" class="cl">
    <a v-if="last" class="btn main" :href="withBase(last.path)">▶ Tiếp tục: {{ last.title }}</a>
    <a v-if="next && (!last || next.path !== last.path)" class="btn" :href="withBase(next.path)">Bài chưa xong đầu tiên: {{ next.label }}</a>
  </div>
</template>

<style scoped>
.cl { display: flex; gap: 10px; flex-wrap: wrap; margin: 16px 0; }
.btn { display: inline-flex; align-items: center; min-height: 44px; padding: 0 18px; border-radius: 22px; border: 1px solid var(--vp-c-brand-1); font-weight: 600; text-decoration: none !important; }
.main { background: var(--vp-c-brand-1); color: #fff !important; }
</style>
