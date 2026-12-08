import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import HoldHint from '@/components/common/HoldHint.vue'
import { mountWithVuetify } from '../../helpers'

const TEXT = 'Used to show when your next dose is due.'

// jsdom has no visualViewport for the real overlay; the stub keeps the open state to assert on.
const VTooltip = defineComponent({
  name: 'VTooltip',
  props: { modelValue: Boolean },
  setup(props, { slots }) {
    return () => h('div', [slots.activator?.({ props: {} }), props.modelValue && slots.default?.()])
  },
})

function mountHint() {
  return mountWithVuetify(HoldHint, {
    props: { text: TEXT },
    slots: { default: '<p>How often</p>' },
    global: { stubs: { VTooltip } },
  })
}

function pointer(type: string, pointerType: string) {
  const event = new Event(type, { bubbles: true })
  Object.assign(event, { pointerType })
  return event
}

describe('HoldHint', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('gives screen readers the text in place', () => {
    const wrapper = mountHint()
    expect(wrapper.find('.d-sr-only').text()).toBe(TEXT)
  })

  it('shows after a touch hold, not after a tap, and hides after release', async () => {
    vi.useFakeTimers()
    const wrapper = mountHint()
    const el = wrapper.find('.hold-hint').element
    const open = () => wrapper.findComponent({ name: 'VTooltip' }).props('modelValue')

    el.dispatchEvent(pointer('pointerdown', 'touch'))
    vi.advanceTimersByTime(200)
    el.dispatchEvent(pointer('pointerup', 'touch'))
    vi.advanceTimersByTime(1000)
    await nextTick()
    expect(open()).toBe(false)

    el.dispatchEvent(pointer('pointerdown', 'touch'))
    vi.advanceTimersByTime(500)
    await nextTick()
    expect(open()).toBe(true)

    el.dispatchEvent(pointer('pointerup', 'touch'))
    vi.advanceTimersByTime(2500)
    await nextTick()
    expect(open()).toBe(false)
  })

  it('shows on mouse hover', async () => {
    const wrapper = mountHint()
    const el = wrapper.find('.hold-hint').element
    const open = () => wrapper.findComponent({ name: 'VTooltip' }).props('modelValue')
    el.dispatchEvent(pointer('pointerenter', 'mouse'))
    await nextTick()
    expect(open()).toBe(true)
    el.dispatchEvent(pointer('pointerleave', 'mouse'))
    await nextTick()
    expect(open()).toBe(false)
  })
})
