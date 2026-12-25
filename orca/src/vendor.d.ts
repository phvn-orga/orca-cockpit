// The part of Floating UI the panel uses, whose vendored build (../vendor) is
// loaded as classic scripts. Its own typings do not resolve once it is copied.

type FloatingReference = Element | { getBoundingClientRect(): { x: number; y: number; left: number; top: number; right: number; bottom: number; width: number; height: number } }

declare const FloatingUIDOM: {
  computePosition(
    reference: FloatingReference,
    floating: HTMLElement,
    options: { placement: 'top' | 'bottom-end'; middleware: unknown[] },
  ): Promise<{ x: number; y: number }>
  offset(distance: number): unknown
  flip(): unknown
  shift(options: { padding: number; crossAxis?: boolean }): unknown
}
