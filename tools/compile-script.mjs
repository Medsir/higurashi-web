// Compile un script Higurashi (.txt, syntaxe C-like) en JSON : { sections: { nom: Op[] } }
// Op = { fn, args } | { if, then, else } | { set, expr } | { decl }
// Usage: node tools/compile-script.mjs <in.txt> [out.json]
import { readFileSync, writeFileSync } from 'node:fs'

export function tokenize(src) {
  const t = []
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (/\s/.test(c) || c === '﻿') { i++; continue }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2); i = i < 0 ? n : i + 2; continue }
    if (c === '"') {
      let s = ''; i++
      while (i < n && src[i] !== '"') {
        if (src[i] === '\\') {
          const e = src[++i]
          s += e === 'n' ? '\n' : e === 't' ? '\t' : e
        } else s += src[i]
        i++
      }
      i++; t.push({ k: 'str', v: s }); continue
    }
    const num = /^-?\d+(\.\d+)?/.exec(src.slice(i, i + 24))
    if (num && (/\d/.test(c) || (c === '-' && /\d/.test(src[i + 1])))) {
      const prev = t[t.length - 1]
      const isBinary = c === '-' && prev && (prev.k === 'num' || prev.k === 'id' || prev.v === ')')
      if (!isBinary) { t.push({ k: 'num', v: parseFloat(num[0]) }); i += num[0].length; continue }
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i, i + 80))
    if (id) { t.push({ k: 'id', v: id[0] }); i += id[0].length; continue }
    const op = /^(==|!=|<=|>=|&&|\|\||[-+*\/%<>=!(){},;\[\]])/.exec(src.slice(i, i + 2))
    if (op) { t.push({ k: 'p', v: op[0] }); i += op[0].length; continue }
    i++ // caractère inconnu : ignoré
  }
  return t
}

export function parse(tokens) {
  let p = 0
  const peek = () => tokens[p]
  const eat = (v) => { const x = tokens[p]; if (v !== undefined && x?.v !== v) throw new Error(`attendu '${v}', obtenu '${x?.v}' (token ${p})`); p++; return x }
  const PREC = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 }

  function primary() {
    const x = eat()
    if (x.k === 'num' || x.k === 'str') return x.v
    if (x.v === '(') { const e = expr(0); eat(')'); return e }
    if (x.v === '!') return { op: '!', a: primary() }
    if (x.v === '-') return { op: 'neg', a: primary() }
    if (x.k === 'id') {
      if (peek()?.v === '(') {
        eat('('); const args = []
        while (peek()?.v !== ')') { args.push(expr(0)); if (peek()?.v === ',') eat(',') }
        eat(')'); return { call: x.v, args }
      }
      if (x.v === 'TRUE') return true
      if (x.v === 'FALSE') return false
      if (x.v === 'NULL') return null
      return { id: x.v }
    }
    throw new Error(`token inattendu '${x.v}'`)
  }
  function expr(min) {
    let l = primary()
    for (;;) {
      const o = peek()?.v
      const pr = PREC[o]
      if (!pr || pr <= min) return l
      eat(); l = { op: o, a: l, b: expr(pr) }
    }
  }
  function block() {
    const out = []
    eat('{')
    while (peek()?.v !== '}') out.push(...statement())
    eat('}'); return out
  }
  function body() { return peek()?.v === '{' ? block() : statement() }
  function statement() {
    const x = peek()
    if (x.v === ';') { eat(); return [] }
    if (x.v === '{') return block()
    if (x.k === 'id' && (x.v === 'int' || x.v === 'float' || x.v === 'char' || x.v === 'string')) {
      eat(); const name = eat().v
      if (peek()?.v === '[') { while (peek()?.v !== ']') eat(); eat(']') } // déclaration de tableau
      if (peek()?.v === '=') { eat(); const e = expr(0); eat(';'); return [{ set: name, expr: e }] }
      eat(';'); return []
    }
    if (x.k === 'id' && tokens[p + 1]?.v === '[') { // Tab[i] = expr;
      const name = eat().v; eat('['); const idx = expr(0); eat(']'); eat('=')
      const e = expr(0); eat(';')
      return [{ set: `${name}[${typeof idx === 'number' ? idx : 0}]`, expr: e }]
    }
    if (x.k === 'id' && x.v === 'if') {
      eat(); eat('('); const cond = expr(0); eat(')')
      const then = body(); let els = []
      if (peek()?.v === 'else') { eat(); els = body() }
      return [{ if: cond, then, else: els }]
    }
    if (x.k === 'id' && tokens[p + 1]?.v === '=') {
      const name = eat().v; eat('='); const e = expr(0); eat(';'); return [{ set: name, expr: e }]
    }
    const e = expr(0); if (peek()?.v === ';') eat()
    return e && e.call ? [{ fn: e.call, args: e.args }] : []
  }

  const sections = {}
  while (p < tokens.length) {
    const kw = eat() // void
    if (kw.v !== 'void') continue
    const name = eat().v; eat('('); eat(')')
    sections[name] = block()
  }
  return { sections }
}

export function compile(src) { return parse(tokenize(src)) }

if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/')}`) {
  const [inp, out] = process.argv.slice(2)
  const res = compile(readFileSync(inp, 'utf8'))
  if (out) writeFileSync(out, JSON.stringify(res))
  else console.log(Object.entries(res.sections).map(([k, v]) => `${k}: ${v.length} ops`).join('\n'))
}
