import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App.vue';
import { cityCatalog } from '../src/cities';
import { routeFixture } from './routeFixture';

const map = vi.hoisted(() => ({ update: vi.fn(), destroy: vi.fn(), fit: vi.fn() }));
const create = vi.hoisted(() => vi.fn());
vi.mock('../src/walkingMap', () => ({ createWalkingMap: create }));
let wrapper: ReturnType<typeof mount>;
let requests: string[];
beforeEach(() => {
  requests = [];
  create.mockReturnValue(map);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      requests.push(url);
      return new Response(
        JSON.stringify(
          url === '/api/cities'
            ? { cities: cityCatalog.map((city) => ({ ...city, available: true })) }
            : routeFixture(),
        ),
      );
    }),
  );
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
});
afterEach(() => {
  wrapper?.unmount();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
});

it('moves between planning and results without losing endpoints or recreating the map', async () => {
  wrapper = mount(App, { attachTo: document.body });
  await flushPromises();
  expect(wrapper.find('#find-route').attributes('disabled')).toBeDefined();
  expect(wrapper.find('.map-legend').exists()).toBe(false);
  await wrapper.get('[data-example="0"]').trigger('click');
  const endpoints = ['#from-input', '#to-input'].map(
    (id) => (wrapper.get(id).element as HTMLInputElement).value,
  );
  expect(wrapper.find('#suggestions').exists()).toBe(false);
  await wrapper.get('#find-route').trigger('click');
  await flushPromises();
  expect(wrapper.find('.itinerary').exists()).toBe(false);
  expect(wrapper.find('#find-route').exists()).toBe(false);
  expect(wrapper.get('.walk-summary').text()).toContain(endpoints[0]);
  expect(wrapper.findAll('#places-list button')).toHaveLength(3);
  expect(wrapper.find('.map-legend').exists()).toBe(true);
  await wrapper.findAll('.route-option')[1].trigger('click');
  expect(wrapper.get('#places-count').text()).toBe('1 nearby');
  expect(requests.filter((url) => url.startsWith('/api/route'))).toHaveLength(1);
  await wrapper.get('#change-route').trigger('click');
  expect(wrapper.find('#route-results').exists()).toBe(false);
  expect(wrapper.find('#suggestions').exists()).toBe(false);
  expect((wrapper.get('#from-input').element as HTMLInputElement).value).toBe(endpoints[0]);
  expect((wrapper.get('#to-input').element as HTMLInputElement).value).toBe(endpoints[1]);
  expect(document.activeElement).toBe(wrapper.get('#from-input').element);
  expect(wrapper.find('#find-route').attributes('disabled')).toBeUndefined();
  expect(create).toHaveBeenCalledTimes(1);
});

it('switches themes without recalculating or resetting the current walk', async () => {
  wrapper = mount(App);
  await flushPromises();
  expect((wrapper.get('#theme-select').element as HTMLSelectElement).value).toBe('city-stickers');
  await wrapper.get('#theme-select').setValue('street-atlas');
  await wrapper.get('[data-example="0"]').trigger('click');
  await wrapper.get('#find-route').trigger('click');
  await flushPromises();
  await wrapper.findAll('.route-option')[1].trigger('click');
  const summary = wrapper.get('.walk-summary').text();
  await wrapper.get('#theme-select').setValue('city-stickers');
  expect(document.documentElement.dataset.theme).toBe('city-stickers');
  expect(localStorage.getItem('scenic-theme')).toBe('city-stickers');
  expect(wrapper.get('.walk-summary').text()).toBe(summary);
  expect(wrapper.findAll('.route-option')[1].attributes('aria-pressed')).toBe('true');
  expect(requests.filter((url) => url.startsWith('/api/route'))).toHaveLength(1);
  expect(create).toHaveBeenCalledTimes(1);
  expect(map.update).toHaveBeenLastCalledWith(
    expect.objectContaining({ theme: 'city-stickers', selection: 'fastest' }),
  );
  await wrapper.get('#theme-select').setValue('street-atlas');
  expect(localStorage.getItem('scenic-theme')).toBe('street-atlas');
  expect(document.documentElement.dataset.theme).toBe('street-atlas');
});

it.each([
  ['city-stickers', 'city-stickers'],
  ['street-atlas', 'street-atlas'],
  ['unsupported-theme', 'city-stickers'],
])('restores saved preference %s as %s', async (saved, expected) => {
  localStorage.setItem('scenic-theme', saved);
  wrapper = mount(App);
  await flushPromises();
  expect((wrapper.get('#theme-select').element as HTMLSelectElement).value).toBe(expected);
  expect(document.documentElement.dataset.theme).toBe(expected);
  expect(create).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ theme: expected }),
    expect.anything(),
  );
});

it('keeps theme selection usable when browser storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Storage blocked');
  });
  wrapper = mount(App);
  await flushPromises();
  expect(document.documentElement.dataset.theme).toBe('city-stickers');
  await wrapper.get('#theme-select').setValue('street-atlas');
  expect(document.documentElement.dataset.theme).toBe('street-atlas');
  expect((wrapper.get('#theme-select').element as HTMLSelectElement).value).toBe('street-atlas');
});
