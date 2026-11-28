// Interpréteur des scripts Higurashi : exécute les commandes et expose l'état d'affichage.
import { AudioBank } from './audio'
import { ASSETS, cgUrl } from './assets'
import { loadScript } from './script'
import { speakerFromVoice } from './speakers'
import type { Expr, Op, Script } from './script'
import { DEFAULT_SETTINGS, readSave, writeSave } from './storage'
import type { Frame, SaveData, Settings } from './storage'

export interface LayerState { src: string; x: number; y: number; z: number; ms: number; id: number; leaving?: boolean }
export interface LogEntry { speaker: string; text: string; voice?: { name: string; gain: number } }
export interface GameState {
  bg: { src: string | null; color: string; prev: string | null; ms: number; id: number }
  layers: Record<number, LayerState>
  film: { r: number; g: number; b: number; a: number; ms: number } | null
  lines: { speaker: string; text: string; shown: number }[]
  windowOn: boolean
  waiting: boolean
  shake: number
  bgm: Record<number, { name: string; vol: number; loop: boolean }>
  movie: string | null
  choices: string[] | null
}
const blank = (): GameState => ({
  bg: { src: null, color: '#000', prev: null, ms: 0, id: 0 }, layers: {}, film: null,
  lines: [], windowOn: true, waiting: false, shake: 0, bgm: {}, movie: null, choices: null,
})
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
const LINE_CONST: Record<string, number> = { Line_Normal: 0, Line_WaitForInput: 1, Line_ContinueAfterTyping: 2 }

export class Player {
  state: GameState = blank()
  settings: Settings = DEFAULT_SETTINGS
  ep = 1
  order: Record<number, string[]> = {}
  movies: Record<number, string> = {}
  private lines = 0
  private pendingVoice: { name: string; gain: number } | null = null
  private chained = false
  running = false
  skip = false
  auto = false
  log: LogEntry[] = []
  onEnd?: () => void
  private listeners = new Set<() => void>()
  private audio = new AudioBank()
  private frames: Frame[] = []
  private scripts = new Map<string, Script>()
  private token = 0
  private nextId = 1
  private releases = new Set<() => void>()
  private checkpoint: { frames: Frame[]; state: GameState } | null = null
  private globals = new Map<string, number>()
  private locals = new Map<string, number>()
  private strs = new Map<string, string>()
  private warned = new Set<string>()

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getState = () => this.state
  private emit(patch?: Partial<GameState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(f => f()) }

  applySettings(s: Settings) { this.settings = s; this.audio.setVolumes({ bgm: s.bgm, se: s.se, voice: s.voice }) }

  // ---------- démarrage / reprise ----------
  configure(order: Record<number, string[]>, movies: Record<number, string>) { this.order = order; this.movies = movies }

  /** Nouvelle partie d'un épisode, depuis le début (avec l'opening si disponible). */
  async start(ep: number) {
    this.reset(ep)
    const first = this.order[ep]?.[0]
    if (!first) return
    this.frames = [{ script: first, section: 'main', pc: 0 }]
    await this.preload(first)
    this.queueMovie(ep)
    this.emit()
    void this.run()
  }
  async load(save: SaveData) {
    this.reset(save.ep)
    this.frames = clone(save.frames)
    this.state = clone(save.state)
    this.state.waiting = false
    for (const [ch, b] of Object.entries(this.state.bgm)) this.audio.play('bgm', +ch, b.name, b.vol, b.loop)
    for (const f of this.frames) await this.preload(f.script)
    this.emit()
    void this.run()
  }
  saveTo(slot: number) {
    if (!this.checkpoint) return false
    const last = this.checkpoint.state.lines.at(-1)
    const d: SaveData = {
      v: 1, ep: this.ep, ts: Date.now(), preview: last?.text.replace(/\s+/g, ' ').slice(0, 60) ?? '',
      frames: clone(this.checkpoint.frames), state: clone(this.checkpoint.state),
    }
    writeSave(slot, d)
    return true
  }
  autosave() { this.saveTo(0) }
  hasSave(slot: number) { return !!readSave(slot) }
  stop() { this.token++; this.running = false; this.audio.stopAll(); this.releaseAll() }

  private reset(ep: number) {
    this.stop()
    this.ep = ep; this.log = []; this.lines = 0
    this.state = blank(); this.checkpoint = null
    this.globals.clear(); this.locals.clear(); this.strs.clear(); this.skip = false
    this.emit()
  }
  private async preload(name: string) {
    const k = `${this.ep}/${name}`
    if (!this.scripts.has(k)) this.scripts.set(k, await loadScript(this.ep, name))
  }
  /** Script suivant dans l'épisode, ou premier script de l'épisode suivant. */
  private next(script: string): { ep: number; script: string } | null {
    const list = this.order[this.ep] ?? []
    const i = list.indexOf(script)
    if (i >= 0 && i + 1 < list.length) return { ep: this.ep, script: list[i + 1] }
    const eps = Object.keys(this.order).map(Number).sort((a, b) => a - b)
    const ne = eps.find(e => e > this.ep && this.order[e]?.length)
    return ne ? { ep: ne, script: this.order[ne][0] } : null
  }
  /** Programme l'opening d'un épisode s'il existe (joué au début de run()). */
  private queueMovie(ep: number) {
    const mv = this.movies[ep]
    if (mv) this.state.movie = `${ASSETS}/movies/${mv}`
  }
  private async playMovie() {
    if (!this.state.movie) return
    this.emit({ waiting: false })
    await new Promise<void>(res => { this.releases.add(res) })
  }
  /** Appelé par l'overlay vidéo à la fin ou au saut de l'opening. */
  movieDone() { if (this.state.movie) { this.emit({ movie: null }); this.releaseAll() } }

  // ---------- entrées utilisateur ----------
  /** Rejoue la voix d'une entrée de l'historique (canal dédié, sans couper la voix en cours). */
  replayVoice(v: { name: string; gain: number }) { this.audio.play('voice', 99, v.name, v.gain, false) }

  advance() {
    if (this.state.choices) return
    if (this.state.movie) { this.movieDone(); return }
    if (this.typingFinish) { this.typingFinish(); return }
    this.releaseAll()
  }
  private releaseAll() { for (const r of [...this.releases]) r(); this.releases.clear() }
  private typingFinish: (() => void) | null = null
  private choosing: ((i: number) => void) | null = null
  choose(i: number) { this.choosing?.(i) }

  private sleep(ms: number) {
    if (this.skip || ms <= 0) return Promise.resolve()
    return new Promise<void>(res => {
      const done = () => { clearTimeout(t); this.releases.delete(done); res() }
      const t = setTimeout(done, ms)
      this.releases.add(done)
    })
  }
  private waitClick() {
    if (this.skip) return this.sleep(40)
    this.emit({ waiting: true })
    return new Promise<void>(res => {
      let t: ReturnType<typeof setTimeout> | undefined
      const done = () => { if (t) clearTimeout(t); this.releases.delete(done); res() }
      this.releases.add(done)
      if (this.auto) t = setTimeout(done, 1500)
    }).then(() => { this.state.waiting = false })
  }

  // ---------- boucle principale ----------
  private async run() {
    const token = ++this.token
    this.running = true
    await this.playMovie()
    if (token !== this.token) return
    let top = this.frames[0]?.script ?? ''
    while (token === this.token) {
      let f = this.frames.at(-1)
      if (f && this.frames.length === 1) top = f.script
      if (!f) {
        const n = this.next(top)
        if (!n) break
        this.autosave()
        const newEp = n.ep !== this.ep
        this.ep = n.ep; await this.preload(n.script)
        if (token !== this.token) return
        if (newEp) { this.queueMovie(n.ep); this.emit(); await this.playMovie(); if (token !== this.token) return }
        this.frames = [{ script: n.script, section: 'main', pc: 0 }]
        this.emit({ lines: [] })
        f = this.frames[0]
      }
      const ops = this.scripts.get(`${this.ep}/${f.script}`)?.[f.section]
      if (!ops || f.pc >= ops.length) { this.frames.pop(); continue }
      const op = ops[f.pc]
      if ('fn' in op && op.fn === 'OutputLine') {
        this.checkpoint = { frames: clone(this.frames), state: clone(this.state) }
        if (++this.lines % 20 === 0) this.autosave()
      }
      f.pc++
      try { await this.exec(op, f) } catch (e) { console.warn('Erreur script', op, e) }
    }
    if (token === this.token) { this.running = false; this.onEnd?.() }
  }

  private ev(e: Expr): number | string | boolean | null {
    if (e === null || typeof e !== 'object') return e
    if ('id' in e) return LINE_CONST[e.id] ?? this.strs.get(e.id) ?? this.locals.get(e.id) ?? 0
    if ('call' in e) {
      const a = e.args.map(x => this.ev(x))
      switch (e.call) {
        case 'GetGlobalFlag': {
          const k = String(a[0]); const v = this.globals.get(k)
          if (v !== undefined) return v
          if (k === 'GLinemodeSp' || k === 'GChoiceMode') return 1
          if (k === 'GLanguage') return this.settings.lang === 'tr' ? 1 : 0
          return 0
        }
        case 'GetLocalFlag': case 'LoadValueFromLocalWork': return this.locals.get(String(a[0])) ?? 0
        default: return 0
      }
    }
    const a = this.ev(e.a) as number, b = e.b === undefined ? 0 : (this.ev(e.b) as number)
    switch (e.op) {
      case '!': return !a; case 'neg': return -a
      case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return a / b; case '%': return a % b
      case '==': return a === b; case '!=': return a !== b
      case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b
      case '&&': return !!a && !!b; case '||': return !!a || !!b
    }
    return 0
  }

  private async exec(op: Op, f: Frame) {
    if ('jf' in op) { if (!this.ev(op.jf)) f.pc = op.to; return }
    if ('jmp' in op) { f.pc = op.jmp; return }
    if ('set' in op) {
      const v = this.ev(op.expr)
      if (typeof v === 'string') this.strs.set(op.set, v); else this.locals.set(op.set, Number(v))
      return
    }
    const a = op.args.map(x => this.ev(x))
    const n = (i: number) => Number(a[i] ?? 0)
    const s = (i: number) => String(a[i] ?? '')
    const w = async (ms: number, wait: unknown) => { if (wait) await this.sleep(ms) }

    switch (op.fn) {
      case 'OutputLine': return this.outputLine(a)
      case 'OutputLineAll': return
      case 'ClearMessage': this.emit({ lines: [] }); return
      case 'DisableWindow': this.emit({ windowOn: false }); return
      case 'DisplayWindow': this.emit({ windowOn: true }); return
      case 'Wait': return this.sleep(n(0))
      case 'Select': {
        const name = (op.args[1] as { id?: string })?.id ?? ''
        const items = Array.from({ length: n(0) }, (_, i) => this.strs.get(`${name}[${i}]`) ?? `#${i + 1}`)
        this.emit({ choices: items })
        const idx = await new Promise<number>(res => { this.choosing = res })
        this.choosing = null
        this.locals.set('SelectResult', idx)
        this.emit({ choices: null })
        return
      }

      case 'DrawScene': case 'DrawSceneWithMask': case 'DrawBG': {
        const wm = op.fn === 'DrawSceneWithMask'
        const ms = n(wm ? 4 : 1)
        if (op.fn !== 'DrawBG') this.clearLayers(ms) // un changement de scène efface les sprites
        this.setBg(s(0), ms)
        return op.fn === 'DrawBG' ? w(ms, a[2]) : this.sleep(ms)
      }
      case 'ChangeScene': this.clearLayers(n(2)); this.setBg(s(0), n(2)); return this.sleep(n(2))

      case 'ModDrawCharacter': return this.drawLayer(n(0), s(2) + s(3), n(4), n(5), n(15), n(16), a[17])
      case 'ModDrawCharacterWithFiltering': return this.drawLayer(n(0), s(2) + s(3), n(6), n(7), n(14), n(15), a[16])
      case 'DrawBustshot': return this.drawLayer(n(0), s(1), n(2), n(3), n(13), n(14), a[15])
      case 'DrawBustshotWithFiltering': return this.drawLayer(n(0), s(1), n(3), n(4), n(14), n(15), a[16])
      case 'ChangeBustshot': return this.drawLayer(n(0), s(1), n(2), n(3), n(13), n(14), a[15])
      case 'FadeBustshot': this.fadeLayer(n(0), n(6)); return w(n(6), a[7])
      case 'FadeBustshotWithFiltering': this.fadeLayer(n(0), n(6)); return w(n(6), a[7])
      case 'FadeAllBustshots': for (const k of Object.keys(this.state.layers)) this.fadeLayer(+k, n(0)); return w(n(0), a[1])

      case 'DrawFilm': this.emit({ film: { r: n(1), g: n(2), b: n(3), a: n(4) / 255, ms: n(6) } }); return w(n(6), a[7])
      case 'FadeFilm': { const fl = this.state.film; if (fl) this.emit({ film: { ...fl, a: 0, ms: n(1) } }); return w(n(1), a[2]) }
      case 'ShakeScreen': case 'ShakeScreenSx': case 'StartShakingOfAllObjects': this.emit({ shake: this.state.shake + 1 }); return

      case 'PlayBGM': return this.playBgm(n(0), s(1), n(2), true)
      case 'ModPlayBGM': return this.playBgm(n(0), s(1), n(2), !a[4])
      case 'FadeOutBGM': case 'ModFadeOutBGM': {
        this.audio.fadeOut('bgm', n(0), n(1)); delete this.state.bgm[n(0)]
        return w(n(1), a[2])
      }
      case 'StopBGM': this.audio.stop('bgm', n(0)); delete this.state.bgm[n(0)]; return
      case 'PlaySE': this.audio.play('se', n(0), s(1), n(2), false); return
      case 'StopSE': this.audio.stop('se', n(0)); return
      case 'ModPlayVoiceLS': this.pendingVoice = { name: s(2), gain: n(3) || 128 }; this.audio.play('voice', n(0), s(2), n(3) || 128, false); return

      case 'StoreValueToLocalWork': this.locals.set(String(a[0]), n(1)); return
      case 'SetGlobalFlag': this.globals.set(String(a[0]), n(1)); return
      case 'SetLocalFlag': this.locals.set(String(a[0]), n(1)); return
      case 'CallScript': {
        const name = s(0); await this.preload(name)
        this.frames.push({ script: name, section: 'main', pc: 0 }); return
      }
      case 'ModCallScriptSection': {
        const name = s(0); await this.preload(name)
        this.frames.push({ script: name, section: s(1), pc: 0 }); return
      }
      case 'CallSection': this.frames.push({ script: f.script, section: s(0), pc: 0 }); return
      case 'JumpSection': f.section = s(0); f.pc = 0; return

      // Ignorés volontairement (UI Unity, succès, réglages de fenêtre, etc.)
      case 'SetValidityOfInput': case 'SetValidityOfSaving': case 'SetValidityOfSkipping': case 'SavePoint':
      case 'SetSpeedOfMessage': case 'SetValidityOfUserEffectSpeed': case 'EnableJumpingOfReturnIcon':
      case 'GetAchievement': case 'ModSetLayerFilter': case 'StartShakingOfWindow': case 'SetColorOfMessage':
      case 'SetStyleOfMessageSwinging': case 'SetDrawingPointOfMessage': case 'StopFragment': case 'DrawFragment':
      case 'ShowTips': case 'ShowExtras': case 'ShowChapterScreen': case 'ShowChapterPreview': case 'TitleScreen':
      case 'LanguagePrompt': case 'ModPlayMovie': case 'Negative': case 'EnlargeScreen':
        return
      default:
        if (!this.warned.has(op.fn)) { this.warned.add(op.fn); console.info('Commande non gérée :', op.fn) }
    }
  }

  // ---------- commandes ----------
  private async outputLine(a: (number | string | boolean | null)[]) {
    const tr = this.settings.lang === 'tr'
    const pick = (jp: unknown, other: unknown) => String((tr && other ? other : jp) ?? '')
    const text = pick(a[1], a[3]).replace(/<[^>]*>/g, '')
    const flag = Number(a[4] ?? 1)
    // Locuteur : nom explicite, sinon déduit de la voix jouée juste avant, sinon (ligne enchaînée
    // sans clic) le même que la ligne précédente.
    const continuing = this.chained
    let speaker = pick(a[0], a[2])
    if (!speaker && this.pendingVoice) speaker = speakerFromVoice(this.pendingVoice.name)
    else if (!speaker && this.chained) speaker = this.state.lines.at(-1)?.speaker ?? ''
    const voice = this.pendingVoice ?? undefined
    this.pendingVoice = null
    this.chained = flag === LINE_CONST.Line_ContinueAfterTyping
    if (!text) return
    // Style VN : une boîte par ligne de dialogue. Seule une ligne enchaînée sans clic (même locuteur)
    // reste dans la boîte courante, sinon le texte précédent disparaîtrait avant d'être lu.
    const prev = this.state.lines
    const sameBox = continuing && prev.length > 0 && prev[prev.length - 1].speaker === speaker
    const lines = [...(sameBox ? prev : []), { speaker, text, shown: 0 }]
    this.log.push({ speaker, text, voice })
    this.emit({ lines, windowOn: true })
    // machine à écrire
    const idx = lines.length - 1
    await new Promise<void>(res => {
      let stop = false
      const finish = () => { stop = true; this.typingFinish = null; res() }
      this.typingFinish = finish
      const step = () => {
        if (stop) return
        const cur = this.state.lines[idx]
        if (!cur) return finish()
        const fast = this.skip || this.settings.textSpeed <= 0
        const shown = fast ? text.length : Math.min(text.length, cur.shown + 1)
        const ls = this.state.lines.slice(); ls[idx] = { ...cur, shown }
        this.emit({ lines: ls })
        if (shown >= text.length) return finish()
        setTimeout(step, 1000 / Math.max(1, this.settings.textSpeed))
      }
      step()
    })
    // le clic qui a terminé la frappe ne compte pas comme "suivant"
    const ls = this.state.lines.slice(); if (ls[idx]) ls[idx] = { ...ls[idx], shown: text.length }
    this.emit({ lines: ls })
    if (flag !== LINE_CONST.Line_ContinueAfterTyping) await this.waitClick()
  }

  private setBg(name: string, ms: number) {
    const url = cgUrl(name)
    const color = name === 'white' ? '#fff' : '#000'
    const b = this.state.bg
    this.emit({ bg: { src: url && name !== 'black' && name !== 'white' ? url : null, color, prev: b.src, ms, id: this.nextId++ } })
  }
  private async drawLayer(layer: number, name: string, x: number, y: number, z: number, ms: number, wait: unknown) {
    const src = cgUrl(name)
    if (!src) { console.info('Sprite introuvable :', name); return }
    const old = this.state.layers[layer]
    const replacing = !!old && !old.leaving
    if (replacing) { // précharge pour remplacer l'ancien sprite sans flash ni double affichage
      const img = new Image(); img.src = src
      await img.decode().catch(() => undefined)
    }
    // Remplacement : pas de fondu (l'ancien sprite disparaît net). Nouvelle entrée : fondu d'apparition.
    this.emit({ layers: { ...this.state.layers, [layer]: { src, x, y, z: z || layer, ms: replacing ? 0 : ms, id: this.nextId++ } } })
    if (wait) await this.sleep(ms)
  }
  private clearLayers(ms: number) { for (const k of Object.keys(this.state.layers)) this.fadeLayer(+k, Math.min(ms, 300)) }
  private fadeLayer(layer: number, ms: number) {
    const l = this.state.layers[layer]
    if (!l) return
    this.emit({ layers: { ...this.state.layers, [layer]: { ...l, leaving: true, ms } } })
    const tok = this.token
    setTimeout(() => {
      if (tok !== this.token) return
      const cur = this.state.layers[layer]
      if (cur?.leaving && cur.id === l.id) { const ls = { ...this.state.layers }; delete ls[layer]; this.emit({ layers: ls }) }
    }, ms + 50)
  }
  private playBgm(ch: number, name: string, vol: number, loop: boolean) {
    this.audio.play('bgm', ch, name, vol, loop)
    this.state.bgm[ch] = { name, vol, loop }
  }
}
