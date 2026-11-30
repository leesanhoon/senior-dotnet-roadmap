// Hiệu ứng âm thanh tổng hợp bằng WebAudio (không cần file mp3)
const KEY = 'senior-net:sound'
let ctx: AudioContext | null = null
export const soundOn = () => typeof localStorage !== 'undefined' && localStorage.getItem(KEY) !== 'off'
export const setSound = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

function ac() {
  if (!ctx) { const C = (window as any).AudioContext || (window as any).webkitAudioContext; if (!C) return null; ctx = new C() }
  if (ctx!.state === 'suspended') ctx!.resume()
  return ctx
}
function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.18) {
  const c = ac(); if (!c) return
  const o = c.createOscillator(), g = c.createGain()
  o.type = type; o.frequency.setValueAtTime(freq, c.currentTime + start)
  g.gain.setValueAtTime(0.0001, c.currentTime + start)
  g.gain.exponentialRampToValueAtTime(vol, c.currentTime + start + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur)
  o.connect(g).connect(c.destination); o.start(c.currentTime + start); o.stop(c.currentTime + start + dur + 0.05)
}
export const sfx = {
  tap() { if (soundOn()) tone(660, 0, 0.06, 'triangle', 0.07) },
  correct() { if (soundOn()) { tone(784, 0, 0.12, 'sine'); tone(1175, 0.09, 0.22, 'sine') } },
  wrong() { if (soundOn()) { tone(220, 0, 0.16, 'square', 0.06); tone(180, 0.12, 0.22, 'square', 0.06) } },
  combo() { if (soundOn()) [880, 1109, 1319].forEach((f, i) => tone(f, i * 0.06, 0.14, 'triangle', 0.12)) },
  match() { if (soundOn()) tone(988, 0, 0.1, 'sine', 0.12) },
  heart() { if (soundOn()) { tone(330, 0, 0.2, 'sawtooth', 0.05); tone(262, 0.15, 0.3, 'sawtooth', 0.05) } },
  finish() { if (soundOn()) [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.09, 0.3, 'triangle', 0.13)) },
  fail() { if (soundOn()) [392, 330, 262].forEach((f, i) => tone(f, i * 0.14, 0.3, 'sine', 0.12)) },
}
