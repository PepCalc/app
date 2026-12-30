import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { db } from '@/db'
import { createAppRouter } from '@/router'
import { useProtocolsStore } from '@/stores/protocols'
import { useSettingsStore } from '@/stores/settings'
import { useShelfStore } from '@/stores/shelf'
import AddVialView from '@/views/AddVialView.vue'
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

async function mountAddVial(path = '/stack/new') {
  const pinia = setActivePinia(createPinia())
  const shelf = useShelfStore()
  const protocols = useProtocolsStore()
  const settings = useSettingsStore()
  await Promise.all([shelf.load(), protocols.load(), settings.load()])

  const router = createAppRouter(createMemoryHistory())
  await router.push(path)
  await router.isReady()

  const wrapper = mountWithVuetify(AddVialView, {
    global: { plugins: [pinia, router] },
  })
  mounted.push(wrapper)
  await flushPromises()
  return { wrapper, router, shelf }
}

describe('AddVialView', () => {
  it('combines mixed date into the vial card, wraps Save/Cancel in a card, expands the bottom estimate, and saves', async () => {
    const { wrapper, router, shelf } = await mountAddVial('/stack/new?peptide=semaglutide')
    expect(wrapper.find('h1').text()).toBe('Add a vial')

    // Four cards total: 1 · Peptide, 2 · Vial (with Mixed date and notes), Save card, Estimate card.
    const topCards = wrapper.findAll('.add-vial-top > .v-card')
    expect(topCards).toHaveLength(2)
    expect(topCards[1]!.text()).toContain('2 · Vial')
    expect(topCards[1]!.text()).toContain('Mixed date and notes')

    const saveCard = wrapper.get('[data-testid="save-vial-card"]')
    expect(saveCard.text()).toContain('Semaglutide')
    expect(saveCard.text()).toContain('Save vial to shelf')
    expect(saveCard.text()).toContain('Cancel')

    const estimateCard = wrapper.get('[data-testid="estimate-section-card"]')
    const toggle = estimateCard.get('button.estimate-toggle')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(estimateCard.text()).toContain('~15 units')

    await toggle.trigger('click')
    await flushPromises()
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('[data-testid="rough-estimate-headline"]').text()).toContain('~15')
    expect(wrapper.find('figure.syringe').exists()).toBe(true)

    const saveBtn = saveCard.findAll('button').find((b) => b.text().includes('Save vial to shelf'))!
    await saveBtn.trigger('click')
    await vi.waitFor(() => {
      expect(shelf.vials).toHaveLength(1)
      expect(router.currentRoute.value.name).toBe('peptide')
    })

    expect(shelf.vials[0]!.peptideId).toBe('semaglutide')
    expect(router.currentRoute.value.params).toEqual({ key: 'semaglutide' })
  })

  it('shows concentration-only when usual dose is cleared', async () => {
    const { wrapper } = await mountAddVial('/stack/new?peptide=semaglutide')
    await wrapper
      .get('[data-testid="estimate-section-card"] button.estimate-toggle')
      .trigger('click')
    await flushPromises()

    const clearBtn = wrapper.findAll('button').find((b) => b.text().trim() === 'Clear')!
    await clearBtn.trigger('click')
    await flushPromises()

    const estimate = wrapper.get('[data-testid="rough-draw-estimate"]')
    expect(estimate.text()).toContain('Concentration')
    expect(estimate.text()).toContain('Enter a usual dose')
    expect(wrapper.find('[data-testid="rough-estimate-headline"]').exists()).toBe(false)
  })

  it('prefills custom peptide details when opened from a peptide page (?from=)', async () => {
    const pre = setActivePinia(createPinia())
    const shelf = useShelfStore(pre)
    await shelf.load()
    await shelf.addVial({
      peptideId: null,
      name: 'Epitalon',
      kind: 'single',
      route: 'subq',
      unit: 'mg',
      amount: 10,
      diluentMl: 2,
      components: null,
      typicalDose: { value: 1, unit: 'mg' },
      pkOverride: null,
      reconstitutedAt: '2026-10-01T08:00:00.000Z',
      status: 'active',
      notes: '',
    })

    const { wrapper } = await mountAddVial('/stack/new?from=name%3Aepitalon')
    expect(wrapper.text()).toContain('Epitalon')
    expect(wrapper.get('[data-testid="estimate-section-card"]').text()).toContain('~20 units')
  })
})
