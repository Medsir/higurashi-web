// Les scripts Higurashi ne donnent presque jamais le nom du locuteur dans OutputLine.
// On le déduit du fichier de voix joué juste avant la ligne (ex. "s01/02/xxxxx" → dossier "02").
// HYPOTHÈSE à vérifier : numéros de personnage → nom. Corrigez/complétez cette table au besoin.
// Les ids inconnus ne donnent aucun nom (mieux qu'un mauvais nom).
export const VOICE_SPEAKERS: Record<string, string> = {
  '01': 'Keiichi',
  '02': 'Rena',
  '03': 'Mion',
  '04': 'Shion',
  '05': 'Rika',
  '06': 'Satoko',
  '07': 'Satoshi',
}

const seen = new Set<string>()

/** Nom du locuteur à partir d'un nom de fichier de voix, ou '' si inconnu. */
export function speakerFromVoice(voice: string): string {
  const parts = voice.split(/[/\\_]/)
  const i = parts.findIndex(p => /^s\d{2}$/i.test(p))
  const id = i >= 0 && /^\d{2}$/.test(parts[i + 1] ?? '') ? parts[i + 1] : ''
  const name = VOICE_SPEAKERS[id] ?? ''
  if (import.meta.env.DEV && !seen.has(`${id}|${voice.slice(0, 12)}`)) {
    seen.add(`${id}|${voice.slice(0, 12)}`)
    console.info('[voix]', voice, '→ id', id || '?', '→', name || '(inconnu)')
  }
  return name
}

const FALLBACK_COLOR = '#d9a3a3'
// [motifs (romaji / français / japonais), couleur du nom]
const COLORS: [RegExp, string][] = [
  [/mion|魅音/i, '#5fd16f'],
  [/shion|詩音/i, '#38d1b0'],
  [/rena|レナ|竜宮/i, '#ff9a3c'],
  [/keiichi|圭一/i, '#c9a27a'],
  [/rika|梨花/i, '#5aa5ff'],
  [/satoko|沙都子/i, '#ffd84a'],
  [/satoshi|悟史/i, '#9ab6d6'],
  [/hanyuu?|羽入/i, '#c79aff'],
  [/takano|鷹野/i, '#e8605f'],
  [/tomitake|富竹/i, '#8fa8c0'],
  [/irie|入江/i, '#7ad0e0'],
  [/oishi|ōishi|大石/i, '#b8b8b8'],
  [/maman|mama|mom|mother|母/i, '#f29ac6'],
  [/papa|dad|father|父/i, '#6fa0c8'],
]
/** Couleur du nom d'un personnage (couleur par défaut si inconnu). */
export const speakerColor = (name: string) => COLORS.find(([re]) => re.test(name))?.[1] ?? FALLBACK_COLOR
