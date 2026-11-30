import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import Task from './components/Task.vue'
import Progress from './components/Progress.vue'
import Flashcards from './components/Flashcards.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('Task', Task)
    app.component('Progress', Progress)
    app.component('Flashcards', Flashcards)
  },
} satisfies Theme
