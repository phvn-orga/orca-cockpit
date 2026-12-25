// How the panel puts its HTML on the page: the drawn tree is changed in place
// to match the new text, so an element that stays keeps its focus, its hover
// and its running transition. Chevrons turn and colours fade because of it.

export const $ = <T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)
export const byName = (name: string) => $(`[data-f="${CSS.escape(name)}"]`)

/** What ties an element to its place across redraws: its `data-f`, `data-body` or `data-s`, else its id. */
const keyOf = (n: Node) => (n instanceof HTMLElement ? n.dataset.f || n.dataset.body || n.dataset.s || n.id || null : null)
const kindOf = (n: Node) => (n instanceof Element ? (n.getAttribute('class')?.split(' ')[0] ?? '') : '')
const isSame = (live: Node, wanted: Node) => live.nodeName === wanted.nodeName && keyOf(live) === keyOf(wanted) && kindOf(live) === kindOf(wanted)

function syncNode(live: Node, wanted: Node) {
  if (!(live instanceof Element) || !(wanted instanceof Element)) {
    if (live.nodeValue !== wanted.nodeValue) live.nodeValue = wanted.nodeValue
    return
  }
  if (live.isEqualNode(wanted)) return
  if (live instanceof SVGElement) return live.replaceWith(wanted)
  const drawn = textOf(live)
  for (const a of [...live.attributes]) if (!wanted.hasAttribute(a.name)) live.removeAttribute(a.name)
  for (const a of wanted.attributes) if (live.getAttribute(a.name) !== a.value) live.setAttribute(a.name, a.value)
  syncChildren(live, wanted)
  // A field being typed in keeps what it holds until what is drawn for it changes.
  const text = textOf(wanted)
  if (text === null || (text === drawn && live === document.activeElement)) return
  const field = live as HTMLInputElement
  if (field.value !== text) field.value = text
}

/** What a text field is drawn with, null for anything else. */
const textOf = (el: Element) => (el instanceof HTMLTextAreaElement ? el.textContent : el instanceof HTMLInputElement ? (el.getAttribute('value') ?? '') : null)

function syncChildren(live: Node, wanted: Node) {
  const keyed = new Map<string, Node>()
  for (const c of live.childNodes) {
    const k = keyOf(c)
    if (k) keyed.set(k, c)
  }
  let at: Node | null = live.firstChild
  for (const w of [...wanted.childNodes]) {
    const k = keyOf(w)
    const match = k ? keyed.get(k) : at && isSame(at, w) ? at : null
    if (!match || !isSame(match, w)) {
      live.insertBefore(w, at)
      continue
    }
    if (k) keyed.delete(k)
    if (match === at) at = at.nextSibling
    else live.insertBefore(match, at)
    syncNode(match, w)
  }
  while (at) {
    const next = at.nextSibling
    live.removeChild(at)
    at = next
  }
}

const drawn = new WeakMap<Element, string>()

/** Makes `target`'s content match `html`. The same text as last time costs nothing. */
export function morph(target: Element, html: string) {
  if (drawn.get(target) === html) return
  drawn.set(target, html)
  const t = document.createElement('template')
  t.innerHTML = html
  syncChildren(target, t.content)
}

export const isCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Unfolds `el` from nothing, or folds it to nothing; resolves when it is done. */
async function slide(el: HTMLElement, isOpening: boolean) {
  const s = getComputedStyle(el)
  const full = { height: `${el.offsetHeight}px`, paddingTop: s.paddingTop, paddingBottom: s.paddingBottom, marginTop: s.marginTop, marginBottom: s.marginBottom, borderTopWidth: s.borderTopWidth, borderBottomWidth: s.borderBottomWidth, opacity: 1 }
  const none = { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px', borderBottomWidth: '0px', opacity: 0 }
  el.style.overflow = 'hidden'
  const run = el.animate(isOpening ? [none, full] : [full, none], { duration: isOpening ? 200 : 180, easing: 'cubic-bezier(0, 0, .2, 1)', fill: isOpening ? 'none' : 'forwards' })
  await run.finished.catch(() => {})
  el.style.overflow = ''
  return () => run.cancel()
}

/**
 * Folds or unfolds what `button` controls. `flip` changes the state and draws;
 * `bodyOf` finds what is folded, before or after the drawing.
 */
export async function toggleFold(button: HTMLElement, flip: () => void, bodyOf: () => Element | null | undefined) {
  if (isCalm()) return flip()
  if (button.getAttribute('aria-expanded') === 'true') {
    const el = bodyOf()
    if (!(el instanceof HTMLElement)) return flip()
    button.setAttribute('aria-expanded', 'false')
    const release = await slide(el, false)
    release()
    return flip()
  }
  flip()
  const el = bodyOf()
  if (el instanceof HTMLElement) await slide(el, true)
}
