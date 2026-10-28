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
    p.setPoint(0, examples[0].a, 'A', false);
    p.setPoint(1, examples[0].b, 'B', false);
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

  it('debounces the slider, uses lat,lng query coordinates, and clears timers on reset', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>(() => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetch);
    const p = planner();
    p.setPoint(0, examples[0].a, 'A', false);
    p.setPoint(1, examples[0].b, 'B', false);
    p.setDetour(1.5);
    p.setDetour(1.8);
    await vi.advanceTimersByTimeAsync(220);
    expect(fetch).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetch.mock.calls[0][0]), 'http://localhost');
    expect(url.searchParams.get('from')).toBe('37.9767,23.7206');
    expect(url.searchParams.get('detour')).toBe('1.8');
    p.setDetour(2);
    p.reset();
    await vi.advanceTimersByTimeAsync(300);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(p.points.value).toEqual([null, null]);
    expect(p.route.value).toBeNull();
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
