// Build-time: đọc docs/learn-data/week-N.json, render markdown (kèm tô màu code) để trang Học dùng
import fs from 'node:fs'
import path from 'node:path'
import { createMarkdownRenderer } from 'vitepress'

export interface LQ {
  id: string; type: 'mcq' | 'tf' | 'fill' | 'output' | 'match' | 'order' | 'build'; card: number; q: string; explain: string
  code?: string; options?: string[]; answer: number | boolean | string[]
  pairs?: [string, string][]; items?: string[]; distractors?: string[]; mono?: boolean
}
export interface LDay { key: string; week: number; day: number; title: string; cards: { title: string; body: string }[]; questions: LQ[] }
export interface LWeek { week: number; title: string; days: LDay[] }
declare const data: LWeek[]
export { data }

const WEEK_TITLES: Record<number, string> = {
  1: 'C# & .NET bên trong', 2: 'ASP.NET Core', 3: 'Dữ liệu', 4: 'Kiến trúc',
  5: 'Hệ thống phân tán', 6: 'System design & hiệu năng', 7: 'Testing & DevOps', 8: 'Tổng ôn',
}

export default {
  watch: ['../../learn-data/*.json'],
  async load(files: string[]): Promise<LWeek[]> {
    const dir = process.env.LEARN_DATA_DIR || (files[0] ? path.dirname(files[0]) : path.resolve('docs/learn-data'))
    const md = await createMarkdownRenderer(path.resolve('docs'))
    const code = (c: string) => md.render('```csharp\n' + c.replace(/\n+$/, '') + '\n```')
    const out: LWeek[] = []
    for (let w = 1; w <= 8; w++) {
      const f = dir && path.join(dir, `week-${w}.json`)
      const week: LWeek = { week: w, title: WEEK_TITLES[w], days: [] }
      if (f && fs.existsSync(f)) {
        try {
          const raw = JSON.parse(fs.readFileSync(f, 'utf8'))
          for (const d of raw.days || []) {
            const key = `w${w}d${d.day}`
            week.days.push({
              key, week: w, day: d.day, title: d.title,
              cards: (d.cards || []).map((c: any) => ({ title: md.renderInline(c.title), body: md.render(c.body) })),
              questions: (d.questions || []).map((q: any, i: number) => ({
                id: `${key}q${i}`, type: q.type, card: Number.isInteger(q.card) ? q.card : -1, q: md.renderInline(q.q),
                code: q.code ? code(q.code) : undefined,
                options: q.options?.map((o: string) => md.renderInline(String(o))),
                answer: q.answer, explain: md.render(q.explain || ''),
                pairs: q.pairs?.map((p: string[]) => [md.renderInline(p[0]), md.renderInline(p[1])]),
                items: q.items?.map((x: string) => md.renderInline(String(x))),
                distractors: q.distractors,
                mono: q.type === 'build' ? [...q.answer, ...(q.distractors || [])].some((x: string) => /[.;(){}<>=\[\]]|^[a-z]+[A-Z]|^[A-Z][a-z]+[A-Z]/.test(x)) : undefined,
              })),
            })
          }
        } catch (e) { console.warn(`[learn] lỗi đọc ${f}:`, (e as Error).message) }
      }
      out.push(week)
    }
    return out
  },
}
