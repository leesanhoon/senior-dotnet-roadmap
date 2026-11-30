<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { loadTasks, saveTask } from '../store'
const props = defineProps<{ id: string }>()
const done = ref(false)
const refresh = () => { done.value = !!loadTasks()[props.id] }
onMounted(() => { refresh(); window.addEventListener('senior-net:tasks', refresh) })
onUnmounted(() => window.removeEventListener('senior-net:tasks', refresh))
function toggle() { saveTask(props.id, !done.value); refresh() }
</script>

<template>
  <label class="task" :class="{ done }" :data-task="id">
    <input type="checkbox" :checked="done" @change="toggle" />
    <span class="txt"><slot /></span>
    <span class="meter" :data-meter="id" />
  </label>
</template>

<style scoped>
.task { display: flex; gap: 12px; align-items: center; min-height: 44px; padding: 8px 12px; margin: 6px 0; border-radius: 8px; cursor: pointer; border: 1px solid var(--vp-c-divider); flex-wrap: wrap; }
.task:hover { background: var(--vp-c-bg-soft); }
.task input { width: 22px; height: 22px; accent-color: var(--vp-c-brand-1); flex-shrink: 0; }
.txt { flex: 1; min-width: 60%; }
.task.done .txt { text-decoration: line-through; opacity: .6; }
.meter { font-size: 12px; opacity: .75; white-space: nowrap; }
.meter:empty { display: none; }
</style>
