import { expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import EndpointSearch from '../src/components/EndpointSearch.vue';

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
