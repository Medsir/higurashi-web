// Sauvegardes et réglages dans localStorage.
import type { GameState } from './player'

export interface Frame { script: string; section: string; pc: number }
export interface SaveData {
  v: 1
  ep: number
  ts: number
  preview: string
  frames: Frame[]
  state: GameState
}
export interface Settings { lang: 'tr' | 'jp'; textSpeed: number; bgm: number; se: number; voice: number }

export const SLOTS = 12
const SAVE_KEY = 'higurashi:save:'
const SET_KEY = 'higurashi:settings'
export const DEFAULT_SETTINGS: Settings = { lang: 'tr', textSpeed: 30, bgm: 0.7, se: 0.8, voice: 1 }

export function readSave(slot: number): SaveData | null {
  try { const s = localStorage.getItem(SAVE_KEY + slot); return s ? JSON.parse(s) : null } catch { return null }
}
export function writeSave(slot: number, d: SaveData) {
  localStorage.setItem(SAVE_KEY + slot, JSON.stringify(d))
}
export function deleteSave(slot: number) { localStorage.removeItem(SAVE_KEY + slot) }

export function loadSettings(): Settings {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SET_KEY) ?? '{}') } } catch { return DEFAULT_SETTINGS }
}
export function saveSettings(s: Settings) { localStorage.setItem(SET_KEY, JSON.stringify(s)) }

// Indices (Tips) débloqués, par épisode.
const TIPS_KEY = 'higurashi:tips:'
export function readTips(ep: number): string[] {
  try { return JSON.parse(localStorage.getItem(TIPS_KEY + ep) ?? '[]') } catch { return [] }
}
export function addTip(ep: number, id: string) {
  const cur = readTips(ep)
  if (!cur.includes(id)) localStorage.setItem(TIPS_KEY + ep, JSON.stringify([...cur, id]))
}
