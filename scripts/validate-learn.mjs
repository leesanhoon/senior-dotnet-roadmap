// Kiểm tra dữ liệu bài học kiểu Duolingo: node scripts/validate-learn.mjs [week...]
// Mỗi tuần: docs/learn-data/week-N.json
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const dir = path.join(root, 'docs/learn-data')
const weeks = process.argv.slice(2).length ? process.argv.slice(2).map(Number) : [1, 2, 3, 4, 5, 6, 7, 8]
const TYPES = ['mcq', 'tf', 'fill', 'output', 'match', 'order', 'build']
const GAMES = ['match', 'order', 'build']
const words = s => String(s || '').replace(/```[\s\S]*?```/g, ' ').split(/\s+/).filter(Boolean).length
let errors = 0, warns = 0
const err = (w, m) => { errors++; console.log(`✗ tuần ${w}: ${m}`) }
const warn = (w, m) => { warns++; console.log(`! tuần ${w}: ${m}`) }

for (const w of weeks) {
  const f = path.join(dir, `week-${w}.json`)
  if (!fs.existsSync(f)) { err(w, `thiếu file ${f}`); continue }
  let data
  try { data = JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { err(w, `JSON lỗi: ${e.message}`); continue }
  if (data.week !== w) err(w, `"week" phải là ${w}`)
  if (!Array.isArray(data.days) || data.days.length !== 7) { err(w, `"days" phải có đúng 7 phần tử`); continue }
  const counts = { mcq: 0, tf: 0, fill: 0, output: 0, match: 0, order: 0, build: 0 }
  data.days.forEach((d, i) => {
    const at = `ngày ${i + 1}`
    if (d.day !== i + 1) err(w, `${at}: "day" phải là ${i + 1}`)
    if (!d.title || typeof d.title !== 'string') err(w, `${at}: thiếu "title"`)
    if (!Array.isArray(d.cards) || d.cards.length < 4 || d.cards.length > 8) err(w, `${at}: cần 4–8 thẻ lý thuyết (đang có ${d.cards?.length})`)
    for (const [ci, c] of (d.cards || []).entries()) {
      if (!c.title || !c.body) err(w, `${at} thẻ ${ci + 1}: cần "title" và "body"`)
      if (words(c.body) > 110) warn(w, `${at} thẻ ${ci + 1}: ${words(c.body)} từ (nên ≤ 90)`)
      if (/\{\{|\}\}/.test(c.body) && !/```/.test(c.body)) err(w, `${at} thẻ ${ci + 1}: có {{ }} ngoài code block`)
    }
    if (!Array.isArray(d.questions) || d.questions.length !== 13) { err(w, `${at}: cần đúng 13 bài (10 câu thường + match + order + build), đang có ${d.questions?.length}`); return }
    const nc = d.cards?.length || 0
    const per = d.questions.filter(q => GAMES.includes(q.type)).map(q => q.type).sort().join(',')
    if (per !== 'build,match,order') err(w, `${at}: cần đúng 1 match, 1 order, 1 build (đang: ${per || 'không có'})`)
    const covered = new Set(d.questions.map(q => q.card))
    for (let ci = 0; ci < nc - 1; ci++) if (!covered.has(ci)) err(w, `${at}: thẻ ${ci + 1} chưa có bài nào gắn "card": ${ci}`)
    d.questions.forEach((q, qi) => {
      const qa = `${at} câu ${qi + 1}`
      if (!TYPES.includes(q.type)) return err(w, `${qa}: type phải là ${TYPES.join('/')}`)
      counts[q.type]++
      if (!Number.isInteger(q.card) || q.card < 0 || q.card >= nc) err(w, `${qa}: "card" phải là chỉ số thẻ 0..${nc - 1}`)
      if (!q.q) err(w, `${qa}: thiếu "q"`)
      if (!q.explain || words(q.explain) < 6) err(w, `${qa}: "explain" quá ngắn/thiếu`)
      if (words(q.explain) > 80) warn(w, `${qa}: explain ${words(q.explain)} từ (nên ≤ 60)`)
      const uniq = a => new Set(a.map(x => String(x).trim().toLowerCase())).size === a.length
      if (q.type === 'match') {
        if (!Array.isArray(q.pairs) || q.pairs.length < 4 || q.pairs.length > 5) return err(w, `${qa}: match cần 4–5 "pairs"`)
        if (q.pairs.some(p => !Array.isArray(p) || p.length !== 2 || !p[0] || !p[1])) return err(w, `${qa}: mỗi pair là [trái, phải]`)
        if (!uniq(q.pairs.map(p => p[0])) || !uniq(q.pairs.map(p => p[1]))) err(w, `${qa}: match bị trùng`)
        if (q.pairs.some(p => p[0].length > 32 || p[1].length > 70)) err(w, `${qa}: match quá dài (trái ≤ 32, phải ≤ 70 ký tự)`)
        return
      }
      if (q.type === 'order') {
        if (!Array.isArray(q.items) || q.items.length < 3 || q.items.length > 6) return err(w, `${qa}: order cần 3–6 "items" (đúng thứ tự)`)
        if (!uniq(q.items)) err(w, `${qa}: order bị trùng`)
        if (q.items.some(x => String(x).length > 90)) err(w, `${qa}: order item quá dài (≤ 90)`)
        return
      }
      if (q.type === 'build') {
        if (!Array.isArray(q.answer) || q.answer.length < 3 || q.answer.length > 9) return err(w, `${qa}: build cần "answer" là mảng 3–9 mảnh đúng thứ tự`)
        if (!Array.isArray(q.distractors) || q.distractors.length < 2 || q.distractors.length > 4) err(w, `${qa}: build cần 2–4 "distractors"`)
        if (!uniq([...q.answer, ...(q.distractors || [])])) err(w, `${qa}: build có mảnh trùng`)
        if ([...q.answer, ...(q.distractors || [])].some(x => String(x).length > 28)) err(w, `${qa}: build mảnh quá dài (≤ 28)`)
        return
      }
      if (q.type === 'tf') {
        if (typeof q.answer !== 'boolean') err(w, `${qa}: tf cần "answer": true/false`)
        if (q.options) err(w, `${qa}: tf không có "options"`)
      } else {
        if (!Array.isArray(q.options) || q.options.length < 3 || q.options.length > 4) err(w, `${qa}: cần 3–4 "options"`)
        else {
          if (new Set(q.options.map(o => String(o).trim().toLowerCase())).size !== q.options.length) err(w, `${qa}: options bị trùng`)
          if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) err(w, `${qa}: "answer" phải là chỉ số 0..${q.options.length - 1}`)
          if (q.options.some(o => String(o).length > 160)) warn(w, `${qa}: option quá dài`)
        }
        if ((q.type === 'fill' || q.type === 'output') && !q.code) err(w, `${qa}: ${q.type} cần "code"`)
        if (q.type === 'fill' && !String(q.code || '').includes('___')) err(w, `${qa}: fill cần chỗ trống ___ trong "code"`)
      }
      if (q.code && /```/.test(q.code)) err(w, `${qa}: "code" là code thuần, không bọc \`\`\``)
    })
  })
  const n = data.days.length * 13
  const ans = data.days.flatMap(d => d.questions || []).filter(q => !GAMES.includes(q.type) && Number.isInteger(q.answer))
  const dist = [0, 1, 2, 3].map(i => ans.filter(q => q.answer === i).length)
  console.log(`✓ tuần ${w}: ${n} câu — mcq ${counts.mcq}, tf ${counts.tf}, fill ${counts.fill}, output ${counts.output}, match ${counts.match}, order ${counts.order}, build ${counts.build}; vị trí đáp án đúng A/B/C/D = ${dist.join('/')}`)
  if (Math.max(...dist) > ans.length * 0.4) warn(w, `đáp án đúng dồn vào một vị trí quá nhiều — hãy trộn`)
  const tfs = data.days.flatMap(d => d.questions || []).filter(q => q.type === 'tf')
  if (tfs.length && (tfs.every(q => q.answer) || tfs.every(q => !q.answer))) warn(w, `tất cả câu đúng/sai cùng một đáp án — hãy trộn`)
}
console.log(errors ? `\n${errors} lỗi, ${warns} cảnh báo` : `\nOK — 0 lỗi, ${warns} cảnh báo`)
process.exit(errors ? 1 : 0)
