import { create } from 'zustand'
import type { ReactNode } from 'react'

// ---------- toasts ----------
export interface Toast {
  id: number
  text: string
  action?: { label: string; run: () => void }
}
export const useToasts = create<{ list: Toast[] }>(() => ({ list: [] }))
let toastId = 0
export function toast(text: string, action?: Toast['action']) {
  const id = ++toastId
  useToasts.setState((s) => ({ list: [...s.list, { id, text, action }] }))
  setTimeout(() => useToasts.setState((s) => ({ list: s.list.filter((t) => t.id !== id) })), action ? 7000 : 4000)
}

// ---------- context menu ----------
export type MenuItem =
  | { label: string; icon?: ReactNode; hint?: string; danger?: boolean; run: () => void }
  | { divider: true }
  | { colors: string[]; current?: string; pick: (c: string | undefined) => void }
export const useMenu = create<{ x: number; y: number; items: MenuItem[] | null }>(() => ({ x: 0, y: 0, items: null }))
export function openMenu(e: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void }, items: MenuItem[]) {
  e.preventDefault?.()
  e.stopPropagation?.()
  useMenu.setState({ x: e.clientX, y: e.clientY, items })
}
export const closeMenu = () => useMenu.setState({ items: null })

// ---------- node picker ----------
export interface PickerOpts {
  title: string
  /** Hide these ids (and nothing else). */
  exclude?: (id: string) => boolean
  kinds?: ('page' | 'folder')[]
  allowRoot?: boolean
  allowCreate?: boolean
  initialQuery?: string
}
export type PickResult = { id: string | null } | { create: string }
export const usePicker = create<{ opts: PickerOpts | null; resolve: ((r: PickResult | null) => void) | null }>(() => ({ opts: null, resolve: null }))
export function pickNode(opts: PickerOpts): Promise<PickResult | null> {
  return new Promise((resolve) => usePicker.setState({ opts, resolve }))
}

// ---------- command palette / modals ----------
export const useModals = create<{ search: boolean; history: string | null }>(() => ({ search: false, history: null }))
