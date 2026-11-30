<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { cards } from '../../data/flashcards'

// Leitner 5 hộp: hộp n ôn lại sau INTERVAL[n] ngày
const INTERVAL = [0, 1, 2, 4, 8, 16]
const KEY = 'senior-net:cards'
type State = Record<string, { box: number; due: number }>
const state = ref<State>({})
const topic = ref('all')
const showAnswer = ref(false)
const current = ref<string | null>(null)
const today = () => Math.floor(Date.now() / 86400000)

onMounted(() => { try { state.value = JSON.parse(localStorage.getItem(KEY) || '{}') } catch {} ; next() })
const save = () => localStorage.setItem(KEY, JSON.stringify(state.value))

const topics = computed(() => [...new Set(cards.map(c => c.topic))])
const pool = computed(() => cards.filter(c => topic.value === 'all' || c.topic === topic.value))
const dueCards = computed(() => pool.value.filter(c => (state.value[c.id]?.due ?? 0) <= today()))
const card = computed(() => cards.find(c => c.id === current.value))
const mastered = computed(() => pool.value.filter(c => (state.value[c.id]?.box ?? 0) >= 5).length)

function next() {
  showAnswer.value = false
  const d = dueCards.value
  current.value = d.length ? d[Math.floor(Math.random() * d.length)].id : null
}
function grade(ok: boolean) {
  if (!card.value) return
  const s = state.value[card.value.id] ?? { box: 0, due: 0 }
  const box = ok ? Math.min(s.box + 1, 5) : 1
  state.value[card.value.id] = { box, due: today() + INTERVAL[box] }
  save(); next()
}
function resetCards() { if (confirm('Đặt lại toàn bộ flashcard?')) { state.value = {}; save(); next() } }
</script>

<template>
  <div class="fc">
    <div class="toolbar">
      <select v-model="topic" @change="next">
        <option value="all">Tất cả chủ đề</option>
        <option v-for="t in topics" :key="t" :value="t">{{ t }}</option>
      </select>
      <span>Cần ôn hôm nay: <b>{{ dueCards.length }}</b> · Đã thuộc: <b>{{ mastered }}</b>/{{ pool.length }}</span>
    </div>

    <div v-if="card" class="card" @click="showAnswer = true">
      <div class="meta">{{ card.topic }} · hộp {{ state[card.id]?.box ?? 0 }}</div>
      <div class="q" v-html="card.q" />
      <div v-if="showAnswer" class="a" v-html="card.a" />
      <div v-else class="hint">Bấm để xem đáp án (tự trả lời trong đầu trước)</div>
    </div>
    <div v-else class="card done">🎉 Hết thẻ cần ôn hôm nay cho chủ đề này. Quay lại ngày mai!</div>

    <div v-if="card && showAnswer" class="grade">
      <button class="bad" @click="grade(false)">✗ Chưa nhớ</button>
      <button class="good" @click="grade(true)">✓ Nhớ rồi</button>
    </div>
    <p class="note">Ôn theo hộp Leitner: nhớ thì lên hộp và giãn lịch (1→2→4→8→16 ngày), quên thì về hộp 1. <a href="#" @click.prevent="resetCards">Đặt lại</a></p>
  </div>
</template>

<style scoped>
.fc { margin: 16px 0; }
.toolbar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; }
select { border: 1px solid var(--vp-c-divider); border-radius: 6px; padding: 4px 8px; background: var(--vp-c-bg-soft); }
.card { border: 1px solid var(--vp-c-divider); border-radius: 12px; padding: 24px; min-height: 180px; cursor: pointer; background: var(--vp-c-bg-soft); }
.card.done { cursor: default; text-align: center; font-size: 18px; }
.meta { font-size: 12px; opacity: .6; text-transform: uppercase; letter-spacing: .05em; }
.q { font-size: 19px; font-weight: 600; margin: 10px 0 16px; }
.a { border-top: 1px dashed var(--vp-c-divider); padding-top: 14px; line-height: 1.7; }
.hint { opacity: .5; font-style: italic; }
.grade { display: flex; gap: 12px; margin-top: 12px; }
.grade button { flex: 1; padding: 10px; border-radius: 8px; font-weight: 600; color: #fff; }
.bad { background: #d9534f; } .good { background: #2e9d5b; }
.note { font-size: 13px; opacity: .7; }
</style>
