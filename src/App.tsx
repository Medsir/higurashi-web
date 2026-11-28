import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { loadManifest } from './engine/assets'
import type { Manifest } from './engine/assets'
import { Player } from './engine/player'
import { SLOTS, deleteSave, loadSettings, readSave, saveSettings } from './engine/storage'
import type { Settings } from './engine/storage'
import './App.css'

const EP_NAMES: Record<string, string> = {
  1: 'Onikakushi', 2: 'Watanagashi', 3: 'Tatarigoroshi', 4: 'Himatsubushi',
  5: 'Meakashi', 6: 'Tsumihoroboshi', 7: 'Minagoroshi', 8: 'Matsuribayashi',
}
const player = new Player()
if (import.meta.env.DEV) (window as unknown as { __player: Player }).__player = player
type Screen = 'menu' | 'game'
type Panel = null | 'save' | 'load' | 'settings' | 'log'

export default function App() {
  const [manifest, setManifest] = useState<Manifest | null | undefined>(undefined)
  const [screen, setScreen] = useState<Screen>('menu')
  const [panel, setPanel] = useState<Panel>(null)
  const [settings, setSettings] = useState<Settings>(loadSettings)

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
      {screen === 'menu'
        ? <Menu manifest={manifest} onNew={newGame} onContinue={() => loadSlot(0)} onLoad={() => setPanel('load')} onSettings={() => setPanel('settings')} />
        : <Game onPanel={setPanel} />}
      {panel === 'save' && <SlotPanel mode="save" onClose={() => setPanel(null)} onPick={s => { player.saveTo(s); setPanel(null) }} />}
      {panel === 'load' && <SlotPanel mode="load" onClose={() => setPanel(null)} onPick={loadSlot} />}
      {panel === 'settings' && <SettingsPanel s={settings} set={setSettings} onClose={() => setPanel(null)} />}
      {panel === 'log' && <LogPanel onClose={() => setPanel(null)} />}
    </div>
  )
}

function Menu({ manifest, onNew, onContinue, onLoad, onSettings }: { manifest: Manifest; onNew: (ep: number) => void; onContinue: () => void; onLoad: () => void; onSettings: () => void }) {
  const eps = Object.keys(manifest.order).map(Number).sort((a, b) => a - b)
  const [more, setMore] = useState(false)
  const hasAuto = !!readSave(0)
  return (
    <div className="home">
      <div className="home-bg" />
      <div className="home-inner">
        <h1>ひぐらしのなく頃に</h1>
        <h2>Higurashi <span>Web</span></h2>
        <nav>
          <button className="primary" onClick={() => onNew(eps[0])}>Nouvelle partie</button>
          <button disabled={!hasAuto} onClick={onContinue}>Continuer</button>
          <button onClick={onLoad}>Charger</button>
          <button onClick={onSettings}>Réglages</button>
          <button className="ghost" onClick={() => setMore(!more)}>{more ? 'Masquer les épisodes' : 'Commencer un épisode…'}</button>
        </nav>
        {more && (
          <div className="ep-grid">
            {eps.map(ep => <button key={ep} onClick={() => onNew(ep)}><small>Ep. {ep}</small>{EP_NAMES[ep]}</button>)}
          </div>
        )}
      </div>
    </div>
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
              {st.lines[0].speaker && <div className="nameplate">{st.lines[0].speaker}</div>}
              <div className="textbody">
                {st.lines.map((l, i) => <p key={i}>{l.text.slice(0, l.shown)}</p>)}
              </div>
              {st.waiting && <span className="caret">▼</span>}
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

function SlotPanel({ mode, onClose, onPick }: { mode: 'save' | 'load'; onClose: () => void; onPick: (s: number) => void }) {
  const [, force] = useState(0)
  const slots = useMemo(() => Array.from({ length: SLOTS + 1 }, (_, i) => i), [])
  return (
    <Panel title={mode === 'save' ? 'Sauvegarder' : 'Charger'} onClose={onClose}>
      <div className="slots">
        {slots.filter(s => mode === 'save' ? s > 0 : true).map(s => {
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
