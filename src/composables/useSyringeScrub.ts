import { onBeforeUnmount, reactive, type Ref } from 'vue'

/** Finger travel before a touch counts as a drag; matches `useSheetSwipe`. */
const DRAG_SLOP = 6
/** A still touch held this long starts scrubbing, so a vertical scroll never moves the plunger. */
const HOLD_MS = 120
/** Frames the syringe stays pinned after the last change, past Vuetify's 300 ms expand. */
const PIN_FRAMES = 40

export interface ScrubScale {
  /** Drawing x of the empty and the full mark, in viewBox units. */
  emptyX: number
  fullX: number
  /** Snap positions from empty to full. */
  steps: number
  /** Steps between numbered marks, for PageUp and PageDown. */
  bigStep: number
}

/** Where the loupe points: the finger's x and the syringe's top and bottom, in client pixels. */
export interface LoupeAnchor {
  x: number
  top: number
  bottom: number
}

/**
 * The snap step under drawing x `x`, from 1 to `steps`. It never reaches 0: an empty draw has
 * no dose, which would remove the syringe under the finger.
 */
export function stepAt(x: number, scale: ScrubScale): number {
  const raw = ((x - scale.emptyX) / (scale.fullX - scale.emptyX)) * scale.steps
  return Math.min(scale.steps, Math.max(1, Math.round(raw)))
}

/** The step a key press moves to from `fraction`, or null for any other key. */
export function stepForKey(key: string, fraction: number, scale: ScrubScale): number | null {
  const now = Math.round(Math.min(1, fraction) * scale.steps)
  const moves: Record<string, number> = {
    ArrowRight: now + 1,
    ArrowUp: now + 1,
    ArrowLeft: now - 1,
    ArrowDown: now - 1,
    PageUp: now + scale.bigStep,
    PageDown: now - scale.bigStep,
    Home: 1,
    End: scale.steps,
  }
  const next = moves[key]
  return next === undefined ? null : Math.min(scale.steps, Math.max(1, next))
}

function scrollParent(el: Element): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p)
    if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight) {
      return p
    }
  }
  return document.scrollingElement
}

interface Session {
  id: number
  startX: number
  startY: number
  startFraction: number
  mode: 'pending' | 'scrub'
  timer: number
}

/**
 * Press, drag and key handling for an adjustable syringe drawing. Each new snap step calls
 * `pick` with the fill fraction; a cancelled drag restores the fraction it started from.
 */
export function useSyringeScrub(
  svg: Readonly<Ref<SVGSVGElement | null>>,
  scale: () => ScrubScale,
  fraction: () => number,
  pick: (fraction: number) => void,
) {
  const state = reactive({ active: false, anchor: null as LoupeAnchor | null })
  let session: Session | null = null
  let lastStep = -1

  /*
   * A new dose can show or hide fields above the syringe (a preset turning into a custom value),
   * and they animate open. Each frame scrolls the page back by however far the barrel slid, so it
   * stays under the finger.
   */
  let pin = { frame: 0, framesLeft: 0, top: 0 }
  function holdStill(el: SVGSVGElement) {
    if (pin.framesLeft === 0) {
      pin.top = el.getBoundingClientRect().top
      const step = () => {
        const shift = el.getBoundingClientRect().top - pin.top
        if (Math.abs(shift) > 0.5) scrollParent(el)?.scrollBy(0, shift)
        if (--pin.framesLeft > 0) pin.frame = requestAnimationFrame(step)
      }
      pin.frame = requestAnimationFrame(step)
    }
    pin.framesLeft = PIN_FRAMES
  }

  function moveTo(clientX: number, pointerType: string) {
    const el = svg.value
    const matrix = el?.getScreenCTM()
    if (!el || !matrix) return
    // The screen matrix, not the box ratio: max-height letterboxes the drawing on wide screens.
    const x = new DOMPoint(clientX, 0).matrixTransform(matrix.inverse()).x
    const s = scale()
    const step = stepAt(x, s)
    const rect = el.getBoundingClientRect()
    const markX = new DOMPoint(
      s.emptyX + ((s.fullX - s.emptyX) * step) / s.steps,
      0,
    ).matrixTransform(matrix).x
    state.anchor = { x: markX, top: rect.top, bottom: rect.bottom }
    if (step === lastStep) return
    lastStep = step
    // Chrome refuses vibration before the first tap and logs a warning.
    if (pointerType === 'touch' && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(4)
    holdStill(el)
    pick(step / s.steps)
  }

  function begin(e: PointerEvent) {
    if (!session) return
    session.mode = 'scrub'
    window.clearTimeout(session.timer)
    state.active = true
    moveTo(e.clientX, e.pointerType)
  }

  function end() {
    if (session) window.clearTimeout(session.timer)
    session = null
    lastStep = -1
    state.active = false
    state.anchor = null
  }

  function onPointerdown(e: PointerEvent) {
    if (session || (e.pointerType === 'mouse' && e.button !== 0)) return
    // Keeps swipe-to-dismiss sheets and dialogs from reading the drag as theirs.
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    session = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startFraction: fraction(),
      mode: 'pending',
      timer: 0,
    }
    if (e.pointerType === 'mouse') begin(e)
    else session.timer = window.setTimeout(() => begin(e), HOLD_MS)
  }

  function onPointermove(e: PointerEvent) {
    if (!session || e.pointerId !== session.id) return
    if (session.mode === 'scrub') {
      moveTo(e.clientX, e.pointerType)
      return
    }
    const dx = Math.abs(e.clientX - session.startX)
    const dy = Math.abs(e.clientY - session.startY)
    if (dx > DRAG_SLOP && dx >= dy) begin(e)
  }

  function onPointerup(e: PointerEvent) {
    if (!session || e.pointerId !== session.id) return
    // A quick tap sets the draw where it landed.
    if (session.mode === 'pending') moveTo(e.clientX, e.pointerType)
    end()
  }

  function onPointercancel(e: PointerEvent) {
    if (!session || e.pointerId !== session.id) return
    const { mode, startFraction } = session
    end()
    // The page took the gesture as a scroll: put the draw back.
    if (mode === 'scrub' && startFraction !== fraction()) pick(startFraction)
  }

  function onKeydown(e: KeyboardEvent) {
    const s = scale()
    const step = stepForKey(e.key, fraction(), s)
    if (step === null) return
    e.preventDefault()
    pick(step / s.steps)
  }

  onBeforeUnmount(() => {
    end()
    cancelAnimationFrame(pin.frame)
    pin = { frame: 0, framesLeft: 0, top: 0 }
  })

  return {
    state,
    listeners: {
      pointerdown: onPointerdown,
      pointermove: onPointermove,
      pointerup: onPointerup,
      pointercancel: onPointercancel,
      keydown: onKeydown,
    },
  }
}
