// Gestion audio : BGM / SE / voix par canal, avec fondus.
import { bgmUrl, seUrl, voiceUrl } from './assets'

type Kind = 'bgm' | 'se' | 'voice'
export class AudioBank {
  private ch: Record<Kind, Map<number, HTMLAudioElement>> = { bgm: new Map(), se: new Map(), voice: new Map() }
  private vol: Record<Kind, number> = { bgm: 0.7, se: 0.8, voice: 1 }
  private base = new WeakMap<HTMLAudioElement, number>()

  setVolumes(v: Record<Kind, number>) {
    this.vol = v
    for (const k of ['bgm', 'se', 'voice'] as Kind[])
      for (const a of this.ch[k].values()) a.volume = this.level(k, this.base.get(a) ?? 1)
  }
  private level(k: Kind, b: number) { return Math.max(0, Math.min(1, this.vol[k] * b)) }

  play(kind: Kind, ch: number, name: string, gain: number, loop: boolean) {
    this.stop(kind, ch)
    const url = kind === 'bgm' ? bgmUrl(name) : kind === 'se' ? seUrl(name) : voiceUrl(name)
    const a = new Audio(url)
    const b = Math.min(1, gain / 128)
    this.base.set(a, b)
    a.volume = this.level(kind, b)
    a.loop = loop
    a.play().catch(() => { /* fichier absent ou autoplay refusé */ })
    this.ch[kind].set(ch, a)
  }
  stop(kind: Kind, ch: number) {
    const a = this.ch[kind].get(ch)
    if (a) { a.pause(); this.ch[kind].delete(ch) }
  }
  fadeOut(kind: Kind, ch: number, ms: number) {
    const a = this.ch[kind].get(ch)
    if (!a) return
    this.ch[kind].delete(ch)
    if (ms <= 0) { a.pause(); return }
    const v0 = a.volume, t0 = performance.now()
    const id = setInterval(() => {
      const t = (performance.now() - t0) / ms
      if (t >= 1) { clearInterval(id); a.pause() } else a.volume = v0 * (1 - t)
    }, 50)
  }
  stopAll() { for (const k of ['bgm', 'se', 'voice'] as Kind[]) for (const c of [...this.ch[k].keys()]) this.stop(k, c) }
}
