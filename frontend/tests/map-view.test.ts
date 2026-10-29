import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import MapView from '../src/components/MapView.vue';

const { create, instances } = vi.hoisted(() => {
  const instances: {
    update: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    fit: ReturnType<typeof vi.fn>;
  }[] = [];
  const create = vi.fn(() => {
    const instance = { update: vi.fn(), destroy: vi.fn(), fit: vi.fn() };
    instances.push(instance);
    return instance;
  });
  return { create, instances };
});
vi.mock('../src/walkingMap', () => ({ createWalkingMap: create }));
afterEach(() => {
  create.mockClear();
  instances.splice(0);
});
const props = () => ({
  points: [null, null] as [null, null],
  route: null,
  editable: true,
  selection: 'scenic' as const,
  bbox: [23.68, 37.94, 23.78, 38.01] as [number, number, number, number],
  active: 0 as const,
  hint: 'Choose a point',
  select: vi.fn(() => true),
});

it('keeps one map while planner state changes and destroys it on unmount', async () => {
  const wrapper = mount(MapView, { props: props() });
  await flushPromises();
  expect(create).toHaveBeenCalledTimes(1);
  await wrapper.setProps({ points: [[23.73, 37.97], null] });
  expect(create).toHaveBeenCalledTimes(1);
  expect(instances[0].update).toHaveBeenCalled();
  wrapper.unmount();
  expect(instances[0].destroy).toHaveBeenCalledTimes(1);
});

it('does not create a map if unmounted before its lazy import resolves', async () => {
  const wrapper = mount(MapView, { props: props() });
  wrapper.unmount();
  await flushPromises();
  expect(create).not.toHaveBeenCalled();
});

it('passes a location received after mounting to the existing map', async () => {
  const wrapper = mount(MapView, { props: props() });
  await flushPromises();
  await wrapper.setProps({ currentLocation: [23.73, 37.97] });
  expect(create).toHaveBeenCalledTimes(1);
  expect(instances[0].update).toHaveBeenLastCalledWith(
    expect.objectContaining({ currentLocation: [23.73, 37.97], points: [null, null] }),
  );
  wrapper.unmount();
});
