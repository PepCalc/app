import { onBeforeUnmount, reactive, watch, type Ref } from 'vue'

/**
 * Minimum finger travel before locking into a drag; below Chromium's ~8 px and WebKit's ~10 px
 * native scroll thresholds so `touchmove` stays cancelable once a downward drag begins.
 */
const DRAG_SLOP = 6
const FLICK_MIN_OFFSET = 28
const FLICK_VELOCITY = 0.45
const CANCEL_UP_VELOCITY = -0.3
const VELOCITY_WINDOW_MS = 80
const STATIONARY_MS = 100
const CLICK_SUPPRESS_MS = 350

export interface SheetSwipeMetrics {
  /** Downward translation in CSS pixels (0 or positive). */
  offsetY: number
  /** Recent vertical velocity in px/ms (positive is downward). */
  velocityY: number
  /** Rendered height of the sheet card in CSS pixels. */
  sheetHeight: number
}

/**
 * Pure dismissal decision at finger release: dismisses after a deliberate downward drag
 * (25% of sheet height, clamped to 56..112 px) or a quick downward flick, unless the user
 * flicked upward right before lifting.
 */
export function shouldDismissSheet({
  offsetY,
  velocityY,
  sheetHeight,
}: SheetSwipeMetrics): boolean {
  if (offsetY <= 0) return false
  if (velocityY < CANCEL_UP_VELOCITY) return false
  if (offsetY >= FLICK_MIN_OFFSET && velocityY >= FLICK_VELOCITY) return true
  const threshold = sheetHeight > 0 ? Math.min(112, Math.max(56, sheetHeight * 0.25)) : 72
  return offsetY >= threshold
}

interface DragSession {
  id: number
  startX: number
  startY: number
  lastY: number
  lastTime: number
  velAnchorY: number
  velAnchorTime: number
  mode: 'pending' | 'drag' | 'ignore'
  target: EventTarget | null
}

function asElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) return target
  if (target instanceof Node) return target.parentElement
  return null
}

function hasScrolledAncestor(startTarget: EventTarget | null, root: HTMLElement): boolean {
  const start = asElement(startTarget)
  if (!start) return false
  if (start.closest('[data-sheet-handle]')) return false
  let el: Element | null = start
  while (el) {
    // Allow 1 px tolerance for subpixel scrollTop on high-DPR screens and negative iOS bounce.
    if (el instanceof HTMLElement && el.scrollTop > 1) return true
    if (el === root) break
    el = el.parentElement
  }
  return false
}

function shouldIgnoreStart(startTarget: EventTarget | null, isTouch: boolean): boolean {
  const start = asElement(startTarget)
  if (!start) return false
  if (start.closest('input[type="range"], [data-no-sheet-swipe]')) return true
  if (!isTouch && start.closest('input, textarea, select, [contenteditable="true"]')) return true
  return false
}

function findTouch(list: TouchList, id: number): Touch | undefined {
  for (let i = 0; i < list.length; i++) {
    const touch = list[i]
    if (touch && touch.identifier === id) return touch
  }
  return undefined
}

/**
 * Adds downward swipe-to-dismiss gesture tracking to a bottom sheet's card element across touch
 * (iOS/Android/PWA) and non-touch pointers (mouse/stylus), calling `onDismiss` when released past
 * threshold without stealing scroll from scrollable sheet content.
 */
export function useSheetSwipe(target: Readonly<Ref<HTMLElement | null>>, onDismiss: () => void) {
  const state = reactive({ offsetY: 0, dragging: false })

  let touchSession: DragSession | null = null
  let pointerSession: DragSession | null = null
  let suppressClick = false
  let suppressTimer = 0
  let detachWindowPointer: (() => void) | null = null

  function clearSuppressClick() {
    suppressClick = false
    if (suppressTimer) {
      window.clearTimeout(suppressTimer)
      suppressTimer = 0
    }
  }

  function armSuppressClick() {
    clearSuppressClick()
    suppressClick = true
    suppressTimer = window.setTimeout(() => {
      suppressClick = false
      suppressTimer = 0
    }, CLICK_SUPPRESS_MS)
  }

  function cancelDrag() {
    touchSession = null
    pointerSession = null
    detachWindowPointer?.()
    detachWindowPointer = null
    state.dragging = false
    state.offsetY = 0
  }

  function reset() {
    clearSuppressClick()
    cancelDrag()
  }

  function handleMove(
    session: DragSession,
    x: number,
    y: number,
    time: number,
    el: HTMLElement,
    preventScroll: () => void,
  ) {
    if (session.mode === 'ignore') return
    const dx = x - session.startX
    const dy = y - session.startY

    if (session.mode === 'pending') {
      if (Math.abs(dx) > DRAG_SLOP && Math.abs(dx) >= Math.abs(dy)) {
        session.mode = 'ignore'
        return
      }
      if (dy < -DRAG_SLOP) {
        session.mode = 'ignore'
        return
      }
      if (dy > DRAG_SLOP && dy > Math.abs(dx) * 1.2) {
        if (hasScrolledAncestor(session.target, el)) {
          session.mode = 'ignore'
          return
        }
        session.mode = 'drag'
        state.dragging = true
      } else {
        return
      }
    }

    preventScroll()
    if (time - session.velAnchorTime > VELOCITY_WINDOW_MS) {
      session.velAnchorY = session.lastY
      session.velAnchorTime = session.lastTime
    }
    session.lastY = y
    session.lastTime = time
    state.offsetY = Math.max(0, dy - DRAG_SLOP)
  }

  function handleEnd(session: DragSession, y: number, time: number, el: HTMLElement) {
    if (session.mode === 'drag') {
      armSuppressClick()
      state.offsetY = Math.max(0, y - session.startY - DRAG_SLOP)
      const paused = time - session.lastTime > STATIONARY_MS
      const dt = time - session.velAnchorTime
      const velocityY = !paused && dt > 0 ? (y - session.velAnchorY) / dt : 0
      const sheetHeight = el.getBoundingClientRect().height
      if (shouldDismissSheet({ offsetY: state.offsetY, velocityY, sheetHeight })) {
        // Keep dragging=true and offsetY held so the card does not snap back up while Vuetify exits.
        onDismiss()
        return
      }
    }
    state.dragging = false
    state.offsetY = 0
  }

  watch(
    target,
    (el, _, onCleanup) => {
      if (!el) return
      const root = el

      function onTouchStart(e: TouchEvent) {
        clearSuppressClick()
        if (e.touches.length > 1) {
          cancelDrag()
          return
        }
        if (shouldIgnoreStart(e.target, true)) return
        const t = e.changedTouches[0]
        if (!t) return
        touchSession = {
          id: t.identifier,
          startX: t.clientX,
          startY: t.clientY,
          lastY: t.clientY,
          lastTime: e.timeStamp,
          velAnchorY: t.clientY,
          velAnchorTime: e.timeStamp,
          mode: 'pending',
          target: e.target,
        }
      }

      function onTouchMove(e: TouchEvent) {
        if (!touchSession) return
        if (e.touches.length > 1) {
          cancelDrag()
          return
        }
        const t =
          findTouch(e.touches, touchSession.id) ?? findTouch(e.changedTouches, touchSession.id)
        if (!t) return
        handleMove(touchSession, t.clientX, t.clientY, e.timeStamp, root, () => {
          if (e.cancelable) e.preventDefault()
        })
      }

      function onTouchEnd(e: TouchEvent) {
        if (!touchSession) return
        const t = findTouch(e.changedTouches, touchSession.id)
        if (!t) return
        const session = touchSession
        touchSession = null
        if (e.type === 'touchcancel') {
          state.dragging = false
          state.offsetY = 0
          return
        }
        handleEnd(session, t.clientY, e.timeStamp, root)
      }

      function onPointerDown(e: PointerEvent) {
        clearSuppressClick()
        if (e.pointerType === 'touch' || e.button !== 0) return
        if (shouldIgnoreStart(e.target, false)) return

        detachWindowPointer?.()
        const session: DragSession = {
          id: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          lastY: e.clientY,
          lastTime: e.timeStamp,
          velAnchorY: e.clientY,
          velAnchorTime: e.timeStamp,
          mode: 'pending',
          target: e.target,
        }
        pointerSession = session

        function onPointerMove(moveEvent: PointerEvent) {
          if (!pointerSession || moveEvent.pointerId !== pointerSession.id) return
          handleMove(
            pointerSession,
            moveEvent.clientX,
            moveEvent.clientY,
            moveEvent.timeStamp,
            root,
            () => moveEvent.preventDefault(),
          )
        }

        function onPointerUp(upEvent: PointerEvent) {
          if (!pointerSession || upEvent.pointerId !== pointerSession.id) return
          const active = pointerSession
          pointerSession = null
          detachWindowPointer?.()
          detachWindowPointer = null
          if (upEvent.type === 'pointercancel') {
            state.dragging = false
            state.offsetY = 0
            return
          }
          handleEnd(active, upEvent.clientY, upEvent.timeStamp, root)
        }

        window.addEventListener('pointermove', onPointerMove)
        window.addEventListener('pointerup', onPointerUp)
        window.addEventListener('pointercancel', onPointerUp)
        detachWindowPointer = () => {
          window.removeEventListener('pointermove', onPointerMove)
          window.removeEventListener('pointerup', onPointerUp)
          window.removeEventListener('pointercancel', onPointerUp)
        }
      }

      function onClickCapture(e: MouseEvent) {
        if (!suppressClick) return
        clearSuppressClick()
        e.preventDefault()
        e.stopPropagation()
      }

      function onKeyDown(e: KeyboardEvent) {
        if (e.key === 'Enter' || e.key === ' ') clearSuppressClick()
      }

      root.addEventListener('touchstart', onTouchStart, { passive: true })
      root.addEventListener('touchmove', onTouchMove, { passive: false })
      root.addEventListener('touchend', onTouchEnd, { passive: true })
      root.addEventListener('touchcancel', onTouchEnd, { passive: true })
      root.addEventListener('pointerdown', onPointerDown)
      root.addEventListener('click', onClickCapture, { capture: true })
      root.addEventListener('keydown', onKeyDown, { capture: true })

      onCleanup(() => {
        root.removeEventListener('touchstart', onTouchStart)
        root.removeEventListener('touchmove', onTouchMove)
        root.removeEventListener('touchend', onTouchEnd)
        root.removeEventListener('touchcancel', onTouchEnd)
        root.removeEventListener('pointerdown', onPointerDown)
        root.removeEventListener('click', onClickCapture, { capture: true })
        root.removeEventListener('keydown', onKeyDown, { capture: true })
        reset()
      })
    },
    { immediate: true, flush: 'post' },
  )

  onBeforeUnmount(reset)

  return { state, actions: { reset } }
}
