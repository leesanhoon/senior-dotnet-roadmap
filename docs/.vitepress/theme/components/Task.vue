<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { loadTasks, saveTask } from '../store'
const props = defineProps<{ id: string }>()
const done = ref(false)
onMounted(() => { done.value = !!loadTasks()[props.id] })
function toggle() { done.value = !done.value; saveTask(props.id, done.value) }
</script>

<template>
  <label class="task" :class="{ done }" :data-task="id">
    <input type="checkbox" :checked="done" @change="toggle" />
    <span><slot /></span>
  </label>
</template>

<style scoped>
.task { display: flex; gap: 10px; align-items: flex-start; padding: 6px 10px; margin: 4px 0; border-radius: 6px; cursor: pointer; }
.task:hover { background: var(--vp-c-bg-soft); }
.task input { margin-top: 5px; width: 16px; height: 16px; accent-color: var(--vp-c-brand-1); flex-shrink: 0; }
.task.done span { text-decoration: line-through; opacity: .6; }
</style>
