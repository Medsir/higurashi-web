// Manifest des assets + résolution des noms utilisés par les scripts.
export interface Manifest {
  episodes: Record<string, string[]>
  order: Record<string, string[]>
  movies?: Record<string, string>
  files: { CG: string[] }
}

/** Racine des assets : /assets en local, ou une URL externe (ex. bucket R2) via VITE_ASSETS_BASE. */
export const ASSETS = String(import.meta.env.VITE_ASSETS_BASE ?? '/assets').replace(/\/$/, '')

let manifest: Manifest | null = null
const byBase = new Map<string, string>() // nom sans extension (minuscule) -> chemin relatif CG

const FOLDER_PREF = ['background/', 'scene/', 'flashback/', 'scenario/', 'sprite/', '']

export async function loadManifest(): Promise<Manifest | null> {
  try {
    const r = await fetch(`${ASSETS}/manifest.json`)
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null
    manifest = await r.json()
    if (manifest && !manifest.order) manifest.order = manifest.episodes // ancien manifest
  } catch { return null }
  const m = manifest!
  const score = (p: string) => { const i = FOLDER_PREF.findIndex(f => p.startsWith(f)); return i < 0 ? 99 : i }
  for (const p of m.files.CG) {
    const base = p.replace(/\.[^.]+$/, '').toLowerCase()
    const short = base.split('/').pop()!
    for (const k of [base, short]) {
      const cur = byBase.get(k)
      if (!cur || score(p) < score(cur)) byBase.set(k, p)
    }
  }
  return manifest
}

/** Nom de script ("bg_080", "sprite/re1a_def_a1_0", "black") -> URL. null si absent. */
export function cgUrl(name: string): string | null {
  const k = name.replace(/\.png$/i, '').toLowerCase()
  const p = byBase.get(k) ?? byBase.get(k + '_0')
  return p ? `${ASSETS}/CG/${p}` : null
}
export const bgmUrl = (n: string) => `${ASSETS}/BGM/${n}.ogg`
export const seUrl = (n: string) => `${ASSETS}/SE/${n}.ogg`
export const voiceUrl = (n: string) => `${ASSETS}/voice/${n}.ogg`
