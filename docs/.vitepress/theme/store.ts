const KEY = 'senior-net:tasks'
export function loadTasks(): Record<string, boolean> {
  if (typeof localStorage === 'undefined') return {}
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} }
}
export function saveTask(id: string, done: boolean) {
  const t = loadTasks(); if (done) t[id] = true; else delete t[id]
  localStorage.setItem(KEY, JSON.stringify(t))
  window.dispatchEvent(new CustomEvent('senior-net:tasks'))
}
