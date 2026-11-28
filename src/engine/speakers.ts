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
