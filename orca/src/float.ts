// What floats over the panel: the tooltip (the frame shows no native `title`),
// the one menu open at a time, the toast and a chart's cursor. Floating UI
// places the first two, so they stay inside the sidebar whatever its width.

import { $, morph } from './dom'
import { esc } from './format'
import { icon } from './icons'
import { UNDO_MS } from './model'
import type { Curve } from './spark'
import { pointAt } from './spark'

type Reference = Parameters<typeof FloatingUIDOM.computePosition>[0]

let panel: HTMLElement

const place = async (reference: Reference, el: HTMLElement, placement: 'top' | 'bottom-end') => {
  // Read when used: the vendored scripts load after this module.
  const { computePosition, offset, flip, shift } = FloatingUIDOM
  const { x, y } = await computePosition(reference, el, { placement, middleware: [offset(6), flip(), shift({ padding: 8, crossAxis: true })] })
  el.style.left = `${x}px`
  el.style.top = `${y}px`
}

const layer = (id: string, className: string, role: string) => {
  const el = document.createElement('div')
  Object.assign(el, { id, className, hidden: true })
  el.setAttribute('role', role)
  panel.append(el)
  return el
}

// ---- Tooltip ----

let tip: HTMLElement
let tipTimer: ReturnType<typeof setTimeout> | undefined
let tipFor: Element | null = null

function showTip(text: string, reference: Reference) {
  tip.textContent = text
  tip.hidden = false
  void place(reference, tip, 'top')
}

export function hideTip() {
  clearTimeout(tipTimer)
  tipFor = null
  tip.hidden = true
  cursor.hidden = true
}

/** After a drawing: the tooltip leaves with what it was about. */
export const checkTip = () => void (tipFor && !tipFor.isConnected && hideTip())

const tipAt = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>('[data-tip]') : null)

// ---- A chart's cursor ----

let cursor: HTMLElement

/** Shows the point of `curve` under the pointer, in the chart `host`. */
export function showPoint(host: Element, curve: Curve, clientX: number) {
  const box = $('svg', host as HTMLElement)?.getBoundingClientRect()
  const point = box && pointAt(curve, (clientX - box.left) / box.width)
  if (!box || !point) return
  const frame = panel.getBoundingClientRect()
  const x = box.left + point.x * box.width
  const y = box.top + point.y * box.height
  cursor.hidden = false
  cursor.style.cssText = `--c:${curve.color};left:${x - frame.left}px;top:${box.top - frame.top}px;height:${box.height}px`
  cursor.innerHTML = `<i style="top:${point.y * box.height}px"></i>`
  tipFor = host
  showTip(point.text, { getBoundingClientRect: () => ({ x, y, left: x, right: x, top: y - 4, bottom: y, width: 0, height: 4 }) })
}

// ---- Menu ----

type Menu = { el: HTMLElement; anchor: () => Element | null; html: () => string; onClose?: () => void; isFollowing: boolean }
let menu: Menu | null = null

export const isMenuOpen = () => menu !== null
export const isInMenu = (t: EventTarget | null) => menu !== null && t instanceof Node && menu.el.contains(t)

const isTextField = (el: Element | null) => el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement

/** Closes the menu; `isFocused` brings the focus back to what opened it. */
export function closeMenu(isFocused = false) {
  if (!menu) return
  const { el, anchor, onClose } = menu
  menu = null
  el.remove()
  const from = anchor()
  if (isFocused && from instanceof HTMLElement) from.focus({ preventScroll: true })
  onClose?.()
}

/** Opens a menu next to `anchor`, in place of the one open. It closes when the page scrolls, or goes along with `isFollowing`. */
export function openMenu(anchor: Menu['anchor'], html: Menu['html'], onClose?: () => void, isFollowing = false) {
  closeMenu()
  hideTip()
  const el = document.createElement('div')
  el.className = 'pop'
  el.tabIndex = -1
  panel.append(el)
  const mine: Menu = { el, anchor, html, onClose, isFollowing }
  menu = mine
  drawMenu()
  // The focus enters the menu, on its field or on what is chosen, unless the person is typing in what it completes.
  if (!isTextField(document.activeElement)) ($('input, textarea, [aria-current=true]', el) ?? $('button:enabled', el) ?? el).focus({ preventScroll: true })
  return () => void (menu === mine && closeMenu())
}

/** Draws the open menu again, or closes it when what it was next to left the page. */
export function drawMenu() {
  if (!menu) return
  const from = menu.anchor()
  if (!from?.isConnected) return closeMenu()
  const focused = document.activeElement
  morph(menu.el, menu.html())
  // One moved by the drawing lost the focus.
  if (focused !== document.activeElement && focused instanceof HTMLElement && menu.el.contains(focused)) focused.focus({ preventScroll: true })
  void place(from, menu.el, 'bottom-end')
}

// ---- Toast ----

let toastEl: HTMLElement
let toastTimer: ReturnType<typeof setTimeout> | undefined

let isLasting = false

/** Says a word at the bottom for a moment, with a button when `act` is given, a way back unless `label` says otherwise; `isKept` leaves it until the person does something. */
export function toast(text: string, act?: () => void, tone: 'good' | 'bad' = 'good', isKept = false, label = 'Undo') {
  isLasting = isKept
  toastEl.innerHTML = `${icon(tone === 'good' ? 'check' : 'circle-alert', 14, 2.2)}<span>${esc(text)}</span>${act ? `<button class="b q">${label}</button>` : ''}`
  toastEl.style.setProperty('--c', `var(--${tone})`)
  toastEl.hidden = false
  const hide = () => void (toastEl.hidden = true)
  const button = $('button', toastEl)
  if (button) button.onclick = () => (hide(), act?.())
  clearTimeout(toastTimer)
  if (!isKept) toastTimer = setTimeout(hide, act ? UNDO_MS : 5000)
}

const leaveToast = () => void (isLasting && (toastEl.hidden = true))

/** Puts the floating layer in the panel and listens. Called once. */
export function startFloat(root: HTMLElement) {
  panel = root
  cursor = layer('cursor', '', 'presentation')
  tip = layer('tip', 'tip', 'tooltip')
  toastEl = layer('toast', 'toast', 'status')
  root.addEventListener('pointerover', e => {
    const el = tipAt(e.target)
    if (el === tipFor || (e.target as Element).closest('[data-chart]')) return
    hideTip()
    if (!el) return
    tipTimer = setTimeout(() => {
      if (!el.isConnected) return
      tipFor = el
      showTip(el.dataset.tip ?? '', el)
    }, 350)
  })
  root.addEventListener('pointerleave', hideTip)
  root.addEventListener('focusin', e => {
    const el = tipAt(e.target)
    if (!el || !(e.target as Element).matches(':focus-visible')) return
    tipFor = el
    showTip(el.dataset.tip ?? '', el)
  })
  root.addEventListener('focusout', hideTip)
  root.addEventListener('keydown', leaveToast)
  root.addEventListener('pointerdown', e => {
    hideTip()
    leaveToast()
    if (menu && !isInMenu(e.target) && !menu.anchor()?.contains(e.target as Node)) closeMenu()
  })
  // The page moved under them.
  $('#scroll')!.addEventListener('scroll', () => (hideTip(), menu?.isFollowing ? drawMenu() : closeMenu()), { passive: true })
  addEventListener('resize', () => (hideTip(), drawMenu()))
}
