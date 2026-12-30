import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { db } from '@/db'
import { createAppRouter } from '@/router'
import { useProtocolsStore } from '@/stores/protocols'
import { useSettingsStore } from '@/stores/settings'
import { useShelfStore } from '@/stores/shelf'
import CalculatorView from '@/views/CalculatorView.vue'
import { mountWithVuetify } from '../helpers'

const mounted: { unmount(): void }[] = []

afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
})

beforeEach(async () => {
  vi.restoreAllMocks()
  if (!globalThis.visualViewport) {
    Object.defineProperty(globalThis, 'visualViewport', {
      value: {
        width: 390,
        height: 844,
        offsetLeft: 0,
        offsetTop: 0,
        pageLeft: 0,
        pageTop: 0,
        scale: 1,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    })
  }
  await Promise.all(db.tables.map((t) => t.clear()))
  setActivePinia(createPinia())
})

async function mountCalculator(path = '/calculator') {
  const pinia = setActivePinia(createPinia())
  const shelf = useShelfStore()
  const protocols = useProtocolsStore()
  const settings = useSettingsStore()
  await Promise.all([shelf.load(), protocols.load(), settings.load()])

  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  await router.isReady()

  const wrapper = mountWithVuetify(CalculatorView, {
    global: { plugins: [pinia, router] },
  })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, router, shelf }
}

describe('CalculatorView', () => {
  it('hides the shelf loader on an empty shelf and wraps Set up as a new vial in a card', async () => {
    const empty = await mountCalculator('/calculator')
    expect(empty.wrapper.find('[data-testid="load-existing-vial-card"]').exists()).toBe(false)
    expect(empty.wrapper.get('[data-testid="setup-vial-card"]').text()).toContain(
      'Set up as a new vial',
    )

    const pre = setActivePinia(createPinia())
    const shelf = useShelfStore(pre)
    await shelf.load()
    await shelf.addVial({
      peptideId: 'semaglutide',
      name: 'Semaglutide',
      kind: 'single',
      route: 'subq',
      unit: 'mg',
      amount: 5,
      diluentMl: 3,
      components: null,
      typicalDose: { value: 0.25, unit: 'mg' },
      pkOverride: null,
      reconstitutedAt: '2026-10-01T08:00:00.000Z',
      status: 'active',
      notes: '',
    })

    const seeded = await mountCalculator('/calculator')
    expect(seeded.wrapper.find('[data-testid="load-existing-vial-card"]').exists()).toBe(true)
    expect(seeded.wrapper.text()).toContain('Load existing vial')
  })

  it('calls out an existing vial, locks contents and water, shows estimated remaining, and logs draws', async () => {
    const pre = setActivePinia(createPinia())
    const shelf = useShelfStore(pre)
    await shelf.load()
    const vial = await shelf.addVial({
      peptideId: 'semaglutide',
      name: 'Semaglutide',
      kind: 'single',
      route: 'subq',
      unit: 'mg',
      amount: 5,
      diluentMl: 2,
      components: null,
      typicalDose: { value: 0.5, unit: 'mg' },
      pkOverride: null,
      reconstitutedAt: '2026-10-01T08:00:00.000Z',
      status: 'active',
      notes: '',
    })
    await shelf.addDraw({
      vialId: vial.id,
      takenAt: '2026-10-02T08:00:00.000Z',
      dose: { value: 0.5, unit: 'mg' },
      volumeMl: 0.2,
      syringeId: 'u100-1ml',
      notes: '',
    })

    const { wrapper, shelf: mountedShelf } = await mountCalculator(`/calculator?vial=${vial.id}`)
    const banner = wrapper.get('[data-testid="existing-vial-card"]')
    expect(banner.text()).toContain('From your shelf · Existing vial')
    expect(banner.text()).toContain('Locked')
    expect(banner.text()).toContain('Semaglutide')

    const remaining = wrapper.get('[data-testid="existing-vial-remaining"]')
    expect(remaining.text()).toContain('4.5 mg left')
    expect(remaining.text()).toContain('1.8 mL')
    expect(remaining.text()).toContain('~9 doses left at 0.5 mg')

    const lockedFields = wrapper.get('[data-testid="locked-vial-fields"]')
    expect(lockedFields.text()).toContain('Vial contents · Locked')
    const inputs = lockedFields.findAll('input')
    expect(inputs.length).toBeGreaterThanOrEqual(2)
    for (const input of inputs) {
      expect(input.attributes('readonly')).toBeDefined()
    }

    const logCard = wrapper.get('[data-testid="log-draw-card"]')
    const logBtn = logCard.findAll('button').find((b) => b.text().includes('Log this draw now'))!
    await logBtn.trigger('click')
    await vi.waitFor(() => {
      expect(mountedShelf.draws).toHaveLength(2)
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="existing-vial-remaining"]').text()).toContain('4 mg left')
  })
})
