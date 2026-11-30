import { h } from 'vue'
import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import Task from './components/Task.vue'
import Progress from './components/Progress.vue'
import Flashcards from './components/Flashcards.vue'
import LessonTracker from './components/LessonTracker.vue'
import ContinueLearning from './components/ContinueLearning.vue'
import LearnApp from './components/LearnApp.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, {
    'layout-bottom': () => h(LessonTracker),
  }),
  enhanceApp({ app }) {
    app.component('Task', Task)
    app.component('Progress', Progress)
    app.component('Flashcards', Flashcards)
    app.component('ContinueLearning', ContinueLearning)
    app.component('LearnApp', LearnApp)
  },
} satisfies Theme
