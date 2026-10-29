import { expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import EndpointSearch from '../src/components/EndpointSearch.vue';
import type { SearchPlace } from '../src/types';

const props = { value: '', results: [], visible: false, busy: false };

it('provides a separate GPS action only for the starting point', async () => {
  const start = mount(EndpointSearch, { props: { ...props, index: 0 } });
  const button = start.get('#from-location');
  expect(button.attributes('type')).toBe('button');
  expect(button.attributes('aria-label')).toBe('Use my current location as starting point');
  await button.trigger('click');
  expect(start.emitted('locate')).toHaveLength(1);
  expect(start.emitted('search')).toBeUndefined();
  await start.setProps({ locationBusy: true });
  expect(start.get<HTMLButtonElement>('#from-location').element.disabled).toBe(true);
  expect(start.get('#from-location').attributes('aria-busy')).toBe('true');
  expect(start.get('.field-label').text()).toContain('Locating');
  start.unmount();
  const end = mount(EndpointSearch, { props: { ...props, index: 1 } });
  expect(end.find('#from-location').exists()).toBe(false);
  end.unmount();
});

const results: SearchPlace[] = [
  { name: 'Museum', label: 'Museum, Example Street 15, Athens', coordinates: [23.73, 37.975] },
  { name: 'Garden', label: 'Garden, Athens', coordinates: [23.735, 37.98] },
];

it('submits on Enter, exposes feedback, and does not search on typing or composition', async () => {
  const wrapper = mount(EndpointSearch, {
    props: { ...props, index: 0, message: 'Type a place or address, then press Enter' },
  });
  const input = wrapper.get('input');
  await input.setValue('Museum');
  expect(wrapper.emitted('edit')?.[0]).toEqual(['Museum']);
  expect(wrapper.emitted('search')).toBeUndefined();
  await input.trigger('keydown', { key: 'Enter', isComposing: true });
  expect(wrapper.emitted('search')).toBeUndefined();
  await input.trigger('keydown', { key: 'Enter' });
  expect(wrapper.emitted('search')).toHaveLength(1);
  expect(input.attributes('aria-describedby')).toBe('from-feedback');
  expect(wrapper.get('#from-feedback').text()).toContain('then press Enter');
  await wrapper.setProps({ busy: true, message: 'Searching Athens…' });
  await input.trigger('keydown', { key: 'Enter' });
  expect(wrapper.emitted('search')).toHaveLength(1);
  expect(input.attributes('aria-busy')).toBe('true');
  wrapper.unmount();
});

it('navigates submitted results with arrows and selects the highlighted address on Enter', async () => {
  const wrapper = mount(EndpointSearch, { props: { ...props, index: 0, results, visible: true } });
  const input = wrapper.get('input');
  expect(input.attributes('role')).toBe('combobox');
  expect(input.attributes('aria-expanded')).toBe('true');
  await input.trigger('keydown', { key: 'ArrowDown' });
  expect(input.attributes('aria-activedescendant')).toBe('from-option-0');
  expect(wrapper.get('#from-option-0').attributes('aria-selected')).toBe('true');
  await input.trigger('keydown', { key: 'ArrowUp' });
  expect(input.attributes('aria-activedescendant')).toBe('from-option-1');
  await input.trigger('keydown', { key: 'Enter' });
  expect(wrapper.emitted('select')).toEqual([[results[1]]]);
  expect(wrapper.emitted('search')).toBeUndefined();
  wrapper.unmount();
});

it('preserves click and Tab selection, dismisses with Escape, and resets highlights after editing', async () => {
  const wrapper = mount(EndpointSearch, {
    props: { ...props, index: 1, value: 'Museum', results, visible: true },
  });
  const input = wrapper.get('input');
  await wrapper.get('#to-option-1').trigger('focus');
  expect(input.attributes('aria-activedescendant')).toBe('to-option-1');
  await wrapper.get('#to-option-1').trigger('click');
  expect(wrapper.emitted('select')).toEqual([[results[1]]]);
  await input.trigger('keydown', { key: 'ArrowDown' });
  await wrapper.setProps({ value: 'Garden' });
  expect(input.attributes('aria-activedescendant')).toBeUndefined();
  await input.trigger('keydown', { key: 'Escape' });
  expect(wrapper.emitted('dismiss')).toHaveLength(1);
  expect((input.element as HTMLInputElement).value).toBe('Garden');
  wrapper.unmount();
});
