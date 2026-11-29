import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, ref } from 'vue'
import BottomSheet from '@/components/common/BottomSheet.vue'
import { mountWithVuetify } from '../../helpers'

if (typeof globalThis.visualViewport === 'undefined') {
  Object.defineProperty(globalThis, 'visualViewport', {
    configurable: true,
    value: {
      width: 390,
      height: 844,
      scale: 1,
      offsetLeft: 0,
      offsetTop: 0,
      pageLeft: 0,
      pageTop: 0,
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  })
}

async function flushUi() {
  await nextTick()
  await new Promise((r) => setTimeout(r, 0))
  await nextTick()
}

function dispatchTouch(
  el: EventTarget,
  type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
  y: number,
  timeStamp = 0,
  x = 120,
  id = 1,
) {
  const touch = new Touch({ identifier: id, target: el, clientX: x, clientY: y })
  const list = type === 'touchend' || type === 'touchcancel' ? [] : [touch]
  const ev = new TouchEvent(type, {
    bubbles: true,
    cancelable: true,
    touches: list,
    changedTouches: [touch],
  })
  Object.defineProperty(ev, 'timeStamp', { value: timeStamp })
  el.dispatchEvent(ev)
  return ev
}

function dispatchPointer(
  el: EventTarget,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  y: number,
  timeStamp = 0,
  pointerType: 'mouse' | 'touch' = 'mouse',
) {
  const ev = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 7,
    pointerType,
    button: 0,
    clientX: 120,
    clientY: y,
  })
  Object.defineProperty(ev, 'timeStamp', { value: timeStamp })
  el.dispatchEvent(ev)
  return ev
}

describe('BottomSheet', () => {
  const wrappers: ReturnType<typeof mountWithVuetify>[] = []

  afterEach(() => {
    for (const w of wrappers) w.unmount()
    wrappers.length = 0
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  function mountSheet(initialOpen = true) {
    const onRowClick = vi.fn()
    const Host = defineComponent({
      components: { BottomSheet },
      setup() {
        const open = ref(initialOpen)
        return { open, onRowClick }
      },
      template: `
        <BottomSheet v-model="open" scrollable aria-labelledby="sheet-title">
          <div class="sheet-header">
            <h2 id="sheet-title">Sheet title</h2>
          </div>
          <div class="sheet-scroll" style="overflow-y: auto; max-height: 200px">
            <button type="button" class="sheet-row-btn" @click="onRowClick">Row action</button>
            <input type="text" class="sheet-input" aria-label="Note" />
          </div>
        </BottomSheet>
      `,
    })
    const wrapper = mountWithVuetify(Host, { attachTo: document.body })
    wrappers.push(wrapper)
    return { wrapper, onRowClick }
  }

  function sheetCard(): HTMLElement {
    const card = document.body.querySelector('.v-bottom-sheet .v-card') as HTMLElement
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 484,
      width: 390,
      height: 360,
      top: 484,
      right: 390,
      bottom: 844,
      left: 0,
      toJSON: () => ({}),
    })
    return card
  }

  it('renders a non-announced drag handle and forwards aria-labelledby', async () => {
    mountSheet()
    await flushUi()

    const overlay = document.body.querySelector('.v-bottom-sheet')!
    const handle = overlay.querySelector('.sheet-grabber')!
    expect(overlay.getAttribute('aria-labelledby')).toBe('sheet-title')
    expect(handle.getAttribute('aria-hidden')).toBe('true')
  })

  it('translates while swiping down and dismisses past the threshold', async () => {
    const { wrapper, onRowClick } = mountSheet()
    await flushUi()

    const card = sheetCard()
    const row = card.querySelector('.sheet-row-btn') as HTMLButtonElement
    dispatchTouch(row, 'touchstart', 520, 100)
    const moveEv = dispatchTouch(row, 'touchmove', 640, 350)
    await flushUi()

    expect(moveEv.defaultPrevented).toBe(true)
    expect(card.style.translate).toBe('0 114px')

    dispatchTouch(row, 'touchend', 640, 360)
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await flushUi()

    expect(wrapper.vm.open).toBe(false)
    expect(onRowClick).not.toHaveBeenCalled()

    wrapper.vm.open = true
    await flushUi()
    expect(card.style.translate).toBe('')
  })

  it('snaps back on a short slow drag without activating the touched button', async () => {
    const { wrapper, onRowClick } = mountSheet()
    await flushUi()

    const card = sheetCard()
    const row = card.querySelector('.sheet-row-btn') as HTMLButtonElement
    dispatchTouch(row, 'touchstart', 520, 100)
    dispatchTouch(row, 'touchmove', 540, 220)
    dispatchTouch(row, 'touchmove', 560, 350)
    await flushUi()
    expect(card.style.translate).toBe('0 34px')

    dispatchTouch(row, 'touchend', 560, 360)
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await flushUi()

    expect(wrapper.vm.open).toBe(true)
    expect(card.style.translate).toBe('')
    expect(onRowClick).not.toHaveBeenCalled()

    row.click()
    expect(onRowClick).toHaveBeenCalledTimes(1)
  })

  it('preserves inner scrolling when scrolled down, while still dragging from the handle', async () => {
    const { wrapper } = mountSheet()
    await flushUi()

    const card = sheetCard()
    const scrollBox = card.querySelector('.sheet-scroll') as HTMLElement
    const row = card.querySelector('.sheet-row-btn') as HTMLButtonElement
    scrollBox.scrollTop = 48

    dispatchTouch(row, 'touchstart', 560, 100)
    const scrollMove = dispatchTouch(row, 'touchmove', 680, 300)
    await flushUi()
    expect(scrollMove.defaultPrevented).toBe(false)
    expect(card.style.translate).toBe('')
    dispatchTouch(row, 'touchend', 680, 310)
    expect(wrapper.vm.open).toBe(true)

    const handle = card.querySelector('[data-sheet-handle]') as HTMLElement
    dispatchTouch(handle, 'touchstart', 490, 400)
    dispatchTouch(handle, 'touchmove', 620, 600)
    dispatchTouch(handle, 'touchend', 620, 610)
    await flushUi()
    expect(wrapper.vm.open).toBe(false)
  })

  it('supports mouse drag on desktop while ignoring text selection inside inputs', async () => {
    const { wrapper } = mountSheet()
    await flushUi()

    const card = sheetCard()
    const input = card.querySelector('.sheet-input') as HTMLInputElement
    dispatchPointer(input, 'pointerdown', 560, 100)
    dispatchPointer(window, 'pointermove', 700, 300)
    dispatchPointer(window, 'pointerup', 700, 310)
    await flushUi()
    expect(wrapper.vm.open).toBe(true)

    const header = card.querySelector('.sheet-header') as HTMLElement
    dispatchPointer(header, 'pointerdown', 500, 400)
    dispatchPointer(window, 'pointermove', 640, 600)
    dispatchPointer(window, 'pointerup', 640, 610)
    await flushUi()
    expect(wrapper.vm.open).toBe(false)
  })
})
