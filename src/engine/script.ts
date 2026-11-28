// Chargement des scripts compilés (JSON) et aplatissement des `if` en sauts.
import { ASSETS } from './assets'

export type Expr = number | string | boolean | null | { id: string } | { call: string; args: Expr[] } | { op: string; a: Expr; b?: Expr }
export type RawOp =
  | { fn: string; args: Expr[] }
  | { if: Expr; then: RawOp[]; else: RawOp[] }
  | { set: string; expr: Expr }
export type Op =
  | { fn: string; args: Expr[] }
  | { jf: Expr; to: number }
  | { jmp: number }
  | { set: string; expr: Expr }
export type Script = Record<string, Op[]>

function flatten(raw: RawOp[], out: Op[] = []): Op[] {
  for (const op of raw) {
    if ('if' in op) {
      const jf: Op = { jf: op.if, to: 0 }
      out.push(jf)
      flatten(op.then, out)
      if (op.else.length) {
        const jmp: Op = { jmp: 0 }
        out.push(jmp)
        jf.to = out.length
        flatten(op.else, out)
        jmp.jmp = out.length
      } else jf.to = out.length
    } else out.push(op)
  }
  return out
}

const cache = new Map<string, Promise<Script>>()
export function loadScript(ep: number, name: string): Promise<Script> {
  const key = `${ep}/${name}`
  let p = cache.get(key)
  if (!p) {
    p = fetch(`${ASSETS}/scripts/ep${ep}/${name}.json`)
      .then(r => { if (!r.ok) throw new Error(`Script introuvable: ${key}`); return r.json() })
      .then((j: { sections: Record<string, RawOp[]> }) => {
        const s: Script = {}
        for (const [k, v] of Object.entries(j.sections)) s[k] = flatten(v)
        return s
      })
    cache.set(key, p)
  }
  return p
}
