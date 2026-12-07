import { describe, expect, it } from 'vitest'
import EditableNumber from '@/components/common/EditableNumber.vue'
import { mountWithVuetify } from '../../helpers'

const mountIt = () =>
  mountWithVuetify(EditableNumber, { props: { value: 24, unit: 'units', label: 'Draw' } })

describe('EditableNumber', () => {
  it('turns into a field when tapped and commits a new value on Enter', async () => {
    const wrapper = mountIt()
    expect(wrapper.find('button').attributes('aria-label')).toBe('Draw: 24 units. Edit')
    await wrapper.find('button').trigger('click')
    const input = wrapper.find('input')
    expect((input.element as HTMLInputElement).value).toBe('24')
    await input.setValue('30,5')
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('commit')).toEqual([[30.5]])
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('keeps the old value on Escape', async () => {
    const wrapper = mountIt()
    await wrapper.find('button').trigger('click')
    await wrapper.find('input').setValue('40')
    await wrapper.find('input').trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('commit')).toBeUndefined()
    expect(wrapper.find('button').exists()).toBe(true)
  })

  it('holds a zero or a word in the field as invalid', async () => {
    const wrapper = mountIt()
    await wrapper.find('button').trigger('click')
    for (const bad of ['0', 'abc']) {
      await wrapper.find('input').setValue(bad)
      await wrapper.find('input').trigger('keydown', { key: 'Enter' })
      expect(wrapper.find('input').attributes('aria-invalid')).toBe('true')
    }
    expect(wrapper.emitted('commit')).toBeUndefined()
  })
})
