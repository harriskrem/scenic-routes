import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import { usePlanner } from '../src/usePlanner';
import { examples } from '../src/examples';

const scopes: ReturnType<typeof effectScope>[] = [];
function planner() {
  const scope = effectScope();
  scopes.push(scope);
  const value = scope.run(usePlanner);
  if (!value) throw new Error('Planner scope did not initialize');
  return value;
}
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve: (value: unknown) => resolve(new Response(JSON.stringify(value))) };
}

describe('map address lookup', () => {
  const a: [number, number] = [23.73, 37.975];
  const b: [number, number] = [23.735, 37.98];
  const address = {
    name: 'Museum',
    label: 'Museum, Example Street 15, Athens',
    coordinates: [23.731, 37.976],
  };

  it('selects both points immediately and resolves only labels without invalidating a calculated route', async () => {
    const pending = deferred();
    const fetch = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(new Response(JSON.stringify({ same_route: true })));
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    expect(p.selectMapPoint(0, a)).toBe(true);
    p.setPoint(1, b, 'Garden');
    expect(p.labels.value[0]).toBe('37.97500, 23.73000');
    expect(p.addresses[0].busy).toBe(true);
    expect(p.canCalculate.value).toBe(true);
    await p.findRoute();
    const route = p.route.value;
    pending.resolve({ result: address });
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(p.labels.value).toEqual([address.label, 'Garden']);
    expect(p.points.value).toEqual([a, b]);
    expect(p.route.value).toBe(route);
    expect(p.addresses[0].busy).toBe(false);
    expect(String(fetch.mock.calls[0][0])).toBe('/api/reverse?city=athens&lat=37.975&lon=23.73');
  });

  it.each(['edit', 'replace', 'drag', 'reset', 'city', 'swap', 'example', 'unmount'])(
    'ignores a late address after %s',
    async (action) => {
      const pending = deferred();
      const fetch = vi.fn(() => pending.promise);
      vi.stubGlobal('fetch', fetch);
      const p = planner();
      p.setPoint(1, b, 'Garden');
      p.selectMapPoint(0, a);
      if (action === 'edit') p.edit(0, 'My new query');
      if (action === 'replace') p.setPoint(0, b, 'Replacement');
      if (action === 'drag') p.startDrag(0);
      if (action === 'reset') p.reset();
      if (action === 'city') p.setCity('amsterdam');
      if (action === 'swap') p.swap();
      if (action === 'example') p.chooseExample(p.examples.value[0]);
      if (action === 'unmount') scopes[scopes.length - 1].stop();
      const labels = [...p.labels.value];
      const points = [...p.points.value];
      pending.resolve({ result: address });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(p.labels.value).toEqual(labels);
      expect(p.points.value).toEqual(points);
      expect(
        (fetch.mock.calls[0] as unknown as [string, { signal: AbortSignal }])[1].signal.aborted,
      ).toBe(true);
      expect(p.addresses[0].busy).toBe(false);
    },
  );

  it.each(['no match', 'failure'])('keeps a usable coordinate label after %s', async (outcome) => {
    vi.stubGlobal(
      'fetch',
      outcome === 'failure'
        ? vi.fn().mockRejectedValue(new Error('offline'))
        : vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: null }))),
    );
    const p = planner();
    p.selectMapPoint(0, a);
    p.setPoint(1, b);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(p.points.value[0]).toEqual(a);
    expect(p.labels.value[0]).toBe('37.97500, 23.73000');
    expect(p.addresses[0].message).toContain('ready to use');
    expect(p.canCalculate.value).toBe(true);
  });

  it('lets From and To lookups finish independently and skips rejected map points', async () => {
    const first = deferred(),
      second = deferred();
    const fetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    expect(p.selectMapPoint(0, [0, 0])).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    p.selectMapPoint(0, a);
    p.selectMapPoint(1, b);
    second.resolve({ result: { ...address, label: 'Garden, Athens' } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(p.addresses[0].busy).toBe(true);
    expect(p.labels.value[1]).toBe('Garden, Athens');
    first.resolve({ result: address });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(p.labels.value).toEqual([address.label, 'Garden, Athens']);
  });
});
afterEach(() => {
  scopes.splice(0).forEach((scope) => {
    scope.stop();
  });
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('planner request lifecycle', () => {
  it('never searches on typing; Escape invalidates a late submitted search', async () => {
    const pending = deferred();
    const fetch = vi.fn<typeof globalThis.fetch>(() => pending.promise);
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    p.edit(0, 'Museum');
    expect(fetch).not.toHaveBeenCalled();
    const searching = p.search(0);
    expect(p.searches[0].busy).toBe(true);
    const signal = fetch.mock.calls[0][1] as unknown as { signal: AbortSignal };
    p.clearSearch(0);
    pending.resolve({
      results: [{ name: 'Late museum', label: 'Athens', coordinates: [23.73, 37.97] }],
    });
    await searching;
    expect(signal.signal.aborted).toBe(true);
    expect(p.searches[0]).toMatchObject({ visible: false, busy: false, results: [] });
  });

  it('does not let an old search unlock or replace a newer search', async () => {
    const first = deferred(),
      second = deferred();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
    );
    const p = planner();
    p.edit(0, 'Museum');
    const oldSearch = p.search(0);
    p.edit(0, 'Garden');
    const newSearch = p.search(0);
    first.resolve({ results: [] });
    await oldSearch;
    expect(p.searches[0].busy).toBe(true);
    second.resolve({ results: [{ name: 'Garden', label: 'Athens', coordinates: [23.73, 37.97] }] });
    await newSearch;
    expect(p.searches[0].results[0].name).toBe('Garden');
    expect(p.searches[0].busy).toBe(false);
  });

  it('ignores an old route even when the transport completes after cancellation', async () => {
    const first = deferred(),
      second = deferred();
    const fetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    p.setPoint(0, examples[0].a, 'A');
    p.setPoint(1, examples[0].b, 'B');
    const oldRoute = p.findRoute();
    const newRoute = p.findRoute();
    second.resolve({ same_route: true });
    await newRoute;
    first.resolve({ same_route: false });
    await oldRoute;
    expect(p.route.value?.same_route).toBe(true);
    expect(p.busy.value).toBe(false);
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('waits for explicit calculation after map/search selection, swaps, examples and slider changes', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    expect(p.canCalculate.value).toBe(false);
    p.setPoint(0, examples[0].a);
    p.setPoint(1, examples[0].b, 'Search result');
    p.swap();
    p.chooseExample(examples[0]);
    p.setDetour(1.5);
    p.setDetour(1.8);
    expect(p.canCalculate.value).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    void p.findRoute();
    expect(p.canCalculate.value).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetch.mock.calls[0][0]), 'http://localhost');
    expect(url.searchParams.get('from')).toBe('37.9767,23.7206');
    expect(url.searchParams.get('detour')).toBe('1.8');
    p.setDetour(2);
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(p.busy.value).toBe(false);
    expect(p.canCalculate.value).toBe(true);
    expect(p.status.message).toContain('calculate');
    p.reset();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(p.points.value).toEqual([null, null]);
    expect(p.route.value).toBeNull();
  });

  it('switches route preference locally and clears results when inputs change', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ same_route: true })));
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    p.chooseExample(examples[0]);
    await p.findRoute();
    const result = p.route.value;
    p.selection.value = 'fastest';
    expect(p.route.value).toBe(result);
    expect(p.detour.value).toBe(1.3);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(p.hasCalculated.value).toBe(true);
    p.setPoint(1, examples[1].b);
    expect(p.route.value).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    p.reset();
    expect(p.hasCalculated.value).toBe(false);
  });

  it('ignores a route completed after an endpoint edit and allows retry after failure', async () => {
    const pending = deferred();
    const fetch = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: 'No walking path.' }), { status: 422 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ same_route: true })));
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    p.chooseExample(examples[0]);
    const request = p.findRoute();
    p.edit(1, 'Museum');
    pending.resolve({ same_route: true });
    await request;
    expect(p.route.value).toBeNull();
    expect(p.canCalculate.value).toBe(false);
    p.setPoint(1, examples[0].b);
    await p.findRoute();
    expect(p.status.error).toBe(true);
    expect(p.canCalculate.value).toBe(true);
    await p.findRoute();
    expect(p.route.value?.same_route).toBe(true);
  });

  it('rejects out-of-area points without replacing the previous endpoint', () => {
    const p = planner();
    p.setPoint(0, examples[0].a);
    expect(p.setPoint(0, [0, 0])).toBe(false);
    expect(p.points.value[0]).toEqual(examples[0].a);
    expect(p.status.error).toBe(true);
  });

  it('aborts pending work and prevents late state updates when its owner unmounts', async () => {
    const pending = deferred();
    const fetch = vi.fn<typeof globalThis.fetch>(() => pending.promise);
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    p.edit(0, 'Museum');
    const request = p.search(0);
    scopes[0].stop();
    pending.resolve({ results: [{ name: 'Late', coordinates: [23.73, 37.97] }] });
    await request;
    expect((fetch.mock.calls[0][1] as unknown as { signal: AbortSignal }).signal.aborted).toBe(
      true,
    );
    expect(p.searches[0].results).toEqual([]);
  });
});

it('Change route preserves endpoints, labels and preferences for editing', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(JSON.stringify({ same_route: true }))),
  );
  const p = planner();
  p.chooseExample(examples[0]);
  await p.findRoute();
  const points = [...p.points.value];
  const labels = [...p.labels.value];
  p.selection.value = 'fastest';
  p.changeRoute();
  expect(p.route.value).toBeNull();
  expect(p.points.value).toEqual(points);
  expect(p.labels.value).toEqual(labels);
  expect(p.selection.value).toBe('fastest');
  expect(p.detour.value).toBe(1.3);
  expect(p.canCalculate.value).toBe(true);
  expect(p.status.message).toContain('recalculate');
});
