import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { loadManifest } from './engine/assets'
import type { Manifest } from './engine/assets'
import { Player } from './engine/player'
import { SLOTS, deleteSave, loadSettings, readSave, readTips, saveSettings } from './engine/storage'
import { loadScript } from './engine/script'
import { speakerColor } from './engine/speakers'
import type { Settings } from './engine/storage'
import './App.css'

const EP_NAMES: Record<string, string> = {
  1: 'Onikakushi', 2: 'Watanagashi', 3: 'Tatarigoroshi', 4: 'Himatsubushi',
  5: 'Meakashi', 6: 'Tsumihoroboshi', 7: 'Minagoroshi', 8: 'Matsuribayashi',
}
const player = new Player()
if (import.meta.env.DEV) (window as unknown as { __player: Player }).__player = player
type Screen = 'menu' | 'episodes' | 'game'
type Panel = null | 'save' | 'load' | 'settings' | 'log' | 'tips'

export default function App() {
  const [manifest, setManifest] = useState<Manifest | null | undefined>(undefined)
  const [screen, setScreen] = useState<Screen>('menu')
  const [panel, setPanel] = useState<Panel>(null)
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [epSel, setEpSel] = useState<number | null>(null) // épisode ouvert dans l'écran de choix
  const [loadEp, setLoadEp] = useState<number | null>(null) // filtre du panneau Charger (null = tous)

  useEffect(() => { void loadManifest().then(setManifest) }, [])
  useEffect(() => { player.applySettings(settings); saveSettings(settings) }, [settings])
  useEffect(() => { player.onEnd = () => { player.autosave(); setScreen('menu') } }, [])
  useEffect(() => {
    if (!manifest) return
    const num = <T,>(r: Record<string, T> | undefined) => Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [+k, v])) as Record<number, T>
    player.configure(num(manifest.order), num(manifest.movies as Record<string, string>))
  }, [manifest])

  const newGame = (ep: number) => { setPanel(null); setScreen('game'); void player.start(ep) }
  const loadSlot = (slot: number) => {
    const d = readSave(slot); if (!d) return
    setPanel(null); setScreen('game'); void player.load(d)
  }

  if (manifest === undefined) return <div className="center">Chargement…</div>
  if (manifest === null) return (
    <div className="center help">
      <h1>Higurashi Web</h1>
      <p>Aucun asset trouvé. Générez-les depuis votre installation du jeu :</p>
      <pre>node tools/prepare-assets.mjs "D:/chemin/vers/Higurashi"</pre>
      <p>puis rechargez la page.</p>
    </div>
  )

  return (
    <div className="app">
      {screen === 'menu' && <Menu manifest={manifest} onNew={newGame} onContinue={() => loadSlot(0)} onEpisodes={() => setScreen('episodes')} onSettings={() => setPanel('settings')} />}
      {screen === 'episodes' && <EpisodeSelect manifest={manifest} onBack={() => setScreen('menu')} onPick={setEpSel} />}
      {screen === 'game' && <Game onPanel={p => { if (p === 'load') setLoadEp(null); setPanel(p) }} />}
      {screen === 'episodes' && epSel !== null && panel === null && (
        <EpisodeMenu ep={epSel} onClose={() => setEpSel(null)} onNew={() => { setEpSel(null); newGame(epSel) }}
          onLoad={() => { setLoadEp(epSel); setPanel('load') }} onTips={() => setPanel('tips')} />
      )}
      {panel === 'save' && <SlotPanel mode="save" onClose={() => setPanel(null)} onPick={s => { player.saveTo(s); setPanel(null) }} />}
      {panel === 'load' && <SlotPanel mode="load" ep={loadEp} onClose={() => setPanel(null)} onPick={s => { setEpSel(null); loadSlot(s) }} />}
      {panel === 'tips' && epSel !== null && <TipsPanel ep={epSel} manifest={manifest} lang={settings.lang} onClose={() => setPanel(null)} />}
      {panel === 'settings' && <SettingsPanel s={settings} set={setSettings} onClose={() => setPanel(null)} />}
      {panel === 'log' && <LogPanel onClose={() => setPanel(null)} />}
    </div>
  )
}

function Menu({ manifest, onNew, onContinue, onEpisodes, onSettings }: { manifest: Manifest; onNew: (ep: number) => void; onContinue: () => void; onEpisodes: () => void; onSettings: () => void }) {
  const first = Math.min(...Object.keys(manifest.order).map(Number))
  const hasAuto = !!readSave(0)
  return (
    <div className="home">
      <div className="home-bg" />
      <div className="home-inner">
        <h1>ひぐらしのなく頃に</h1>
        <h2>Higurashi <span>Web</span></h2>
        <nav>
          <button className="primary" onClick={() => onNew(first)}>Nouvelle partie</button>
          <button onClick={onEpisodes}>Choisir un épisode</button>
          <button disabled={!hasAuto} onClick={onContinue}>Continuer</button>
          <button onClick={onSettings}>Réglages</button>
        </nav>
      </div>
    </div>
  )
}

function EpisodeSelect({ manifest, onBack, onPick }: { manifest: Manifest; onBack: () => void; onPick: (ep: number) => void }) {
  const eps = Object.keys(manifest.order).map(Number).sort((a, b) => a - b)
  return (
    <div className="home">
      <div className="home-bg" />
      <div className="home-inner">
        <h2>Choisir un épisode</h2>
        <div className="ep-grid big">
          {eps.map(ep => <button key={ep} onClick={() => onPick(ep)}><small>Ep. {ep}</small>{EP_NAMES[ep]}</button>)}
        </div>
        <nav><button className="ghost" onClick={onBack}>← Retour</button></nav>
      </div>
    </div>
  )
}

function EpisodeMenu({ ep, onClose, onNew, onLoad, onTips }: { ep: number; onClose: () => void; onNew: () => void; onLoad: () => void; onTips: () => void }) {
  const saves = Array.from({ length: SLOTS + 1 }, (_, i) => readSave(i)).filter(d => d?.ep === ep).length
  const tips = readTips(ep).length
  return (
    <Panel title={`Ep. ${ep} · ${EP_NAMES[ep]}`} onClose={onClose}>
      <div className="ep-actions">
        <button className="primary" onClick={onNew}>Nouvelle partie</button>
        <button disabled={saves === 0} onClick={onLoad}>Charger une sauvegarde <small>({saves})</small></button>
        <button onClick={onTips}>Indices <small>({tips} débloqué{tips > 1 ? 's' : ''})</small></button>
      </div>
    </Panel>
  )
}

/** Texte d'un script d'indice : concatène les OutputLine (traduction si dispo). */
async function readTipText(ep: number, name: string, lang: Settings['lang']): Promise<string> {
  const sc = await loadScript(ep, name)
  const out: string[] = []
  for (const ops of Object.values(sc)) for (const op of ops) {
    if (!('fn' in op) || op.fn !== 'OutputLine') continue
    const [, jp, , tr] = op.args as unknown[]
    const t = String((lang === 'tr' && tr ? tr : jp) ?? '').replace(/<[^>]*>/g, '').trim()
    if (t) out.push(t)
  }
  return out.join('\n\n')
}

function TipsPanel({ ep, manifest, lang, onClose }: { ep: number; manifest: Manifest; lang: Settings['lang']; onClose: () => void }) {
  const ids = readTips(ep)
  const scripts = manifest.episodes[ep] ?? []
  // Hypothèse : le script d'un indice a un nom contenant "tips" et l'identifiant de l'indice.
  const findScript = (id: string) => {
    const n = id.replace(/\D/g, '')
    return scripts.find(x => /tips/i.test(x) && n && (x.replace(/\D/g, '').replace(/^0+/, '') === n.replace(/^0+/, '')))
  }
  const [open, setOpen] = useState<string | null>(null)
  const [text, setText] = useState<string>('')
  const show = (id: string) => {
    setOpen(id); setText('…')
    const sc = findScript(id)
    if (!sc) { setText('Contenu indisponible pour cet indice.'); return }
    readTipText(ep, sc, lang).then(t => setText(t || 'Contenu indisponible pour cet indice.')).catch(() => setText('Contenu indisponible pour cet indice.'))
  }
  return (
    <Panel title={`Indices · ${EP_NAMES[ep]}`} onClose={onClose}>
      {ids.length === 0 && <p className="empty">Aucun indice débloqué. Ils se débloquent en jouant l'épisode.</p>}
      <div className="tips">
        {ids.map(id => (
          <div key={id}>
            <button className={open === id ? 'on' : ''} onClick={() => open === id ? setOpen(null) : show(id)}>Indice {id}</button>
            {open === id && <p className="tip-text">{text}</p>}
          </div>
        ))}
      </div>
    </Panel>
  )
}

function MovieOverlay({ src }: { src: string }) {
  return (
    <div className="movie" onClick={e => { e.stopPropagation(); player.movieDone() }}>
      <video src={src} autoPlay onEnded={() => player.movieDone()} onError={() => player.movieDone()} />
      <small>Cliquez pour passer</small>
    </div>
  )
}

function Game({ onPanel }: { onPanel: (p: Panel) => void }) {
  const st = useSyncExternalStore(player.subscribe, player.getState)
  const [, force] = useState(0)
  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Control') player.skip = true
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); player.advance() }
    }
    const up = (e: KeyboardEvent) => { if (e.key === 'Control') player.skip = false }
    addEventListener('keydown', down); addEventListener('keyup', up)
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up) }
  }, [])
  const toggle = (k: 'skip' | 'auto') => { player[k] = !player[k]; if (player[k]) player.advance(); force(x => x + 1) }
  const bg = st.bg
  return (
    <div className="stage-wrap" onClick={() => player.advance()}>
      <div className="stage" ref={stage}>
        {st.movie && <MovieOverlay src={st.movie} />}
        <div className="screen" key={st.shake} data-shake={st.shake > 0}>
          <div className="bg" style={{ background: bg.color }}>
            {bg.prev && <img className="fill" src={bg.prev} alt="" />}
            {bg.src && <img key={bg.id} className="fill fade-in" style={{ animationDuration: `${bg.ms}ms` }} src={bg.src} alt="" />}
          </div>
          {Object.entries(st.layers).sort((a, b) => a[1].z - b[1].z).map(([k, l]) => (
            <div key={k} className="layer" style={{ zIndex: l.z, transform: `translate(calc(var(--u) * ${l.x}), calc(var(--u) * ${-l.y}))` }}>
              <img key={l.id} className={`fill ${l.leaving ? 'fade-out' : 'fade-in'}`} style={{ animationDuration: `${l.ms}ms` }} src={l.src} alt="" />
            </div>
          ))}
          {st.choices && (
            <div className="choices" onClick={e => e.stopPropagation()}>
              {st.choices.map((c, i) => <button key={i} onClick={() => player.choose(i)}>{c}</button>)}
            </div>
          )}
          {st.film && <div className="film" style={{ background: `rgb(${st.film.r},${st.film.g},${st.film.b})`, opacity: st.film.a, transitionDuration: `${st.film.ms}ms` }} />}
          {st.windowOn && st.lines.length > 0 && (
            <div className="textbox" key={st.lines[0].speaker}>
              {st.lines[0].speaker && <div className="nameplate" style={{ color: speakerColor(st.lines[0].speaker) }}>{st.lines[0].speaker}</div>}
              <div className="textbody">
                {st.lines.map((l, i) => (
                  <p key={i}>{l.text.slice(0, l.shown)}{st.waiting && i === st.lines.length - 1 && <span className="caret">▼</span>}</p>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="toolbar" onClick={e => e.stopPropagation()}>
        <button onClick={() => onPanel('save')}>Sauver</button>
        <button onClick={() => onPanel('load')}>Charger</button>
        <button onClick={() => onPanel('log')}>Historique</button>
        <button className={player.auto ? 'on' : ''} onClick={() => toggle('auto')}>Auto</button>
        <button className={player.skip ? 'on' : ''} onClick={() => toggle('skip')}>Skip</button>
        <button onClick={() => onPanel('settings')}>Réglages</button>
        <button onClick={() => { player.autosave(); player.stop(); location.reload() }}>Menu</button>
      </div>
    </div>
  )
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="panel" onClick={e => e.stopPropagation()}>
        <header><h2>{title}</h2><button onClick={onClose}>✕</button></header>
        {children}
      </div>
    </div>
  )
}

function SlotPanel({ mode, ep = null, onClose, onPick }: { mode: 'save' | 'load'; ep?: number | null; onClose: () => void; onPick: (s: number) => void }) {
  const [, force] = useState(0)
  const slots = useMemo(() => Array.from({ length: SLOTS + 1 }, (_, i) => i), [])
  return (
    <Panel title={mode === 'save' ? 'Sauvegarder' : 'Charger'} onClose={onClose}>
      <div className="slots">
        {slots.filter(s => mode === 'save' ? s > 0 : true).filter(s => mode === 'save' || ep === null || readSave(s)?.ep === ep).map(s => {
          const d = readSave(s)
          return (
            <div key={s} className="slot">
              <button disabled={mode === 'load' && !d} onClick={() => onPick(s)}>
                <b>{s === 0 ? 'Auto' : `Slot ${s}`}</b>
                {d ? <><small>Ep. {d.ep} · {d.frames[0]?.script} · {new Date(d.ts).toLocaleString()}</small><em>{d.preview}</em></> : <small>— vide —</small>}
              </button>
              {d && s > 0 && <button className="del" onClick={() => { deleteSave(s); force(x => x + 1) }}>🗑</button>}
            </div>
          )
        })}
      </div>
    </Panel>
  )
}

function SettingsPanel({ s, set, onClose }: { s: Settings; set: (s: Settings) => void; onClose: () => void }) {
  const range = (label: string, k: 'bgm' | 'se' | 'voice' | 'textSpeed', max: number, step: number) => (
    <label>{label}<input type="range" min={0} max={max} step={step} value={s[k]} onChange={e => set({ ...s, [k]: +e.target.value })} /></label>
  )
  return (
    <Panel title="Réglages" onClose={onClose}>
      <div className="settings">
        <label>Langue du texte
          <select value={s.lang} onChange={e => set({ ...s, lang: e.target.value as Settings['lang'] })}>
            <option value="tr">Traduction</option><option value="jp">日本語</option>
          </select>
        </label>
        {range('Vitesse du texte (0 = instantané)', 'textSpeed', 100, 5)}
        {range('Musique', 'bgm', 1, 0.05)}
        {range('Effets', 'se', 1, 0.05)}
        {range('Voix', 'voice', 1, 0.05)}
      </div>
    </Panel>
  )
}

function LogPanel({ onClose }: { onClose: () => void }) {
  return (
    <Panel title="Historique" onClose={onClose}>
      <div className="log">
        {player.log.length === 0 && <p className="empty">— aucun dialogue —</p>}
        {player.log.slice(-200).map((e, i) => (
          <div key={i} className="log-entry">
            <div className="log-head">
              {e.speaker && <b>{e.speaker}</b>}
              {e.voice && <button className="replay" title="Rejouer la voix" onClick={() => player.replayVoice(e.voice!)}>▶ Voix</button>}
            </div>
            <p>{e.text}</p>
          </div>
        ))}
      </div>
    </Panel>
  )
}
