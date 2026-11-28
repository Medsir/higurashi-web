// Prépare public/assets à partir d'une installation Higurashi (Ep1-8).
// Usage: node tools/prepare-assets.mjs <dossier-jeu> [--eps 1,2,3] [--no-voice]
//  - compile Update/*.txt (repli: Scripts/*.txt) en JSON  -> public/assets/scripts/epN/<nom>.json
//  - copie CG, BGM, SE, voice (sans écraser)             -> public/assets/{CG,BGM,SE,voice}
//  - écrit public/assets/manifest.json (liste des fichiers + scripts par épisode)
import { existsSync, readdirSync, statSync, mkdirSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs'
import { join, relative, extname, basename } from 'node:path'
import { compile } from './compile-script.mjs'

const args = process.argv.slice(2)
const root = args.find(a => !a.startsWith('--'))
if (!root) { console.error('Usage: node tools/prepare-assets.mjs <dossier-jeu> [--eps 1,2] [--no-voice]'); process.exit(1) }
const epsArg = args[args.indexOf('--eps') + 1]
const wanted = args.includes('--eps') ? epsArg.split(',').map(Number) : [1, 2, 3, 4, 5, 6, 7, 8]
const noVoice = args.includes('--no-voice')
const noMovies = args.includes('--no-movies')
const OUT = join(process.cwd(), 'public', 'assets')
const MEDIA = new Set(['.png', '.jpg', '.ogg', '.mp3', '.wav'])

function findDataDir(n) {
  const name = `HigurashiEp0${n}_Data`
  for (const base of [root, ...readdirSync(root).map(d => join(root, d))]) {
    const p = join(base, name, 'StreamingAssets')
    if (existsSync(p)) return p
  }
  return null
}

const files = { CG: [], BGM: [], SE: [], voice: [] }
let copied = 0
function copyTree(src, dst, key) {
  if (!existsSync(src)) return
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, e.name), d = join(dst, e.name)
    if (e.isDirectory()) { copyTree(s, d, key); continue }
    if (!MEDIA.has(extname(e.name).toLowerCase())) continue
    const rel = relative(join(OUT, key), d).replace(/\\/g, '/')
    if (!files[key].includes(rel)) files[key].push(rel)
    if (existsSync(d)) continue
    mkdirSync(dst, { recursive: true })
    copyFileSync(s, d); copied++
  }
}

const manifest = { episodes: {}, files }
for (const n of wanted) {
  const sa = findDataDir(n)
  if (!sa) { console.warn(`Ep${n}: introuvable, ignoré`); continue }
  const upd = join(sa, 'Update'), std = join(sa, 'Scripts')
  const names = new Map()
  for (const dir of [std, upd]) // Update écrase Scripts
    if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.txt')) names.set(f, join(dir, f))
  const outDir = join(OUT, 'scripts', `ep${n}`)
  mkdirSync(outDir, { recursive: true })
  const list = []
  for (const [f, p] of names) {
    const id = basename(f, '.txt').replace(/[^A-Za-z0-9_-]/g, '')
    if (!id || ['flow', 'init', 'dummy'].includes(id)) continue
    try {
      writeFileSync(join(outDir, id + '.json'), JSON.stringify(compile(readFileSync(p, 'utf8'))))
      list.push(id)
    } catch (e) { console.warn(`Ep${n}/${f}: ${e.message}`) }
  }
  manifest.episodes[n] = list.sort()
  // Ordre de lecture : ordre des CallScript dans flow.txt (hors fins alternatives / bonus)
  const flowPath = names.get('flow.txt')
  const seen = new Set()
  const order = []
  if (flowPath) {
    let txt = readFileSync(flowPath, 'utf8').replace(/\/\/.*$/gm, '')
    const g = txt.search(/void\s+Game\s*\(/)
    if (g >= 0) txt = txt.slice(g) // on ignore les sections de menu/finale placées avant Game()
    for (const m of txt.matchAll(/CallScript\s*\(\s*"([^"]+)"/g)) {
      const id = m[1]
      if (seen.has(id) || !list.includes(id) || /bad|omake|tips|staff|_end$/i.test(id)) continue
      seen.add(id); order.push(id)
    }
  }
  manifest.order ??= {}
  manifest.order[n] = order.length ? order : list.filter(id => !/^z|omake/.test(id))
  // Opening (vidéo) : --no-movies évite la copie, mais une vidéo déjà copiée reste déclarée
  const mdir = join(sa, 'movies')
  const dst = join(OUT, 'movies', `ep${n}.mp4`)
  if (!noMovies && existsSync(mdir)) {
    const mv = readdirSync(mdir).find(f => f.toLowerCase().endsWith('.mp4'))
    if (mv && !existsSync(dst)) { mkdirSync(join(OUT, 'movies'), { recursive: true }); copyFileSync(join(mdir, mv), dst) }
  }
  if (existsSync(dst)) { manifest.movies ??= {}; manifest.movies[n] = `ep${n}.mp4` }
  copyTree(join(sa, 'CG'), join(OUT, 'CG'), 'CG')
  copyTree(join(sa, 'BGM'), join(OUT, 'BGM'), 'BGM')
  copyTree(join(sa, 'SE'), join(OUT, 'SE'), 'SE')
  if (!noVoice) copyTree(join(sa, 'voice'), join(OUT, 'voice'), 'voice')
  console.log(`Ep${n}: ${list.length} scripts, ${copied} fichiers copiés au total`)
}
// seuls les CG sont résolus par nom au runtime : on ne liste pas BGM/SE/voix (manifeste ~10x plus léger)
manifest.files = { CG: files.CG }
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest))
console.log('manifest.json écrit')
