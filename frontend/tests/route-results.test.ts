import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import RouteResults from '../src/components/RouteResults.vue';
import { routeFixture } from './routeFixture';

it('shows selected-route places, traits and warnings and resets expansion on route switching', async () => {
  const route = routeFixture();
  const wrapper = mount(RouteResults, {
    props: { route, selection: 'scenic', selectedPlace: null },
  });
  expect(wrapper.findAll('#places-list button')).toHaveLength(8);
  expect(wrapper.get('#warning-list').text()).toContain('Scenic stairs');
  expect(wrapper.get('#route-traits').text()).toContain('Patches of green');
  await wrapper.setProps({ selectedPlace: 'scenic-9' });
  expect(wrapper.findAll('#places-list button')).toHaveLength(10);
  expect(wrapper.findAll('#places-list button')[9].attributes('aria-pressed')).toBe('true');
  await wrapper.findAll('#places-list button')[0].trigger('click');
  expect(wrapper.emitted('place')?.[0]).toEqual([route.scenic.pois[0]]);
  await wrapper.findAll('.route-option')[1].trigger('click');
  expect(wrapper.emitted('selection')?.[0]).toEqual(['fastest']);
  await wrapper.setProps({ selection: 'fastest' });
  expect(wrapper.findAll('#places-list button')).toHaveLength(1);
  expect(wrapper.get('#places-list').text()).toContain('Direct place');
  expect(wrapper.get('#warning-list').text()).toBe('Direct gate');
  expect(wrapper.get('#route-traits').text()).toBe('');
  await wrapper.setProps({ selection: 'scenic' });
  expect(wrapper.findAll('#places-list button')).toHaveLength(8);
});

it('explains empty places and identical routes', () => {
  const route = routeFixture();
  route.scenic.pois = [];
  route.same_route = true;
  const wrapper = mount(RouteResults, {
    props: { route, selection: 'scenic', selectedPlace: null },
  });
  expect(wrapper.get('#places-list').text()).toContain('No named places');
  expect(wrapper.get('#route-benefit').text()).toContain('The direct way');
});
