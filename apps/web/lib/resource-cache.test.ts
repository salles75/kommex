import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  invalidateResourceTag,
  loadResource,
  peekResource,
  readFreshGet,
  rememberGet,
  resetResourceCache,
  generationForPath,
} from './resource-cache';

describe('resource cache', () => {
  afterEach(() => {
    resetResourceCache();
    vi.useRealTimers();
  });

  it('reuses a fresh result and dedupes the request already in flight', async () => {
    let calls = 0;
    const loader = () => {
      calls += 1;
      return Promise.resolve(['cliente']);
    };

    const [first, second] = await Promise.all([
      loadResource('screen:customers', loader, { tags: ['customers'] }),
      loadResource('screen:customers', loader, { tags: ['customers'] }),
    ]);

    expect(first).toEqual(['cliente']);
    expect(second).toEqual(['cliente']);
    expect(calls).toBe(1);
    expect(peekResource<string[]>('screen:customers')?.fresh).toBe(true);
    await loadResource('screen:customers', loader, { tags: ['customers'] });
    expect(calls).toBe(1);
  });

  it('drops cached reads after a related write', async () => {
    await loadResource('screen:sales', () => Promise.resolve([{ id: '1' }]), {
      tags: ['sales', 'customers'],
    });
    rememberGet('customers', [{ id: 'c1' }], generationForPath('customers'));

    invalidateResourceTag('customers');

    expect(peekResource('screen:sales')).toBeNull();
    expect(readFreshGet('customers')).toBeUndefined();
  });

  it('ignores a response that finished after the cache was cleared', async () => {
    let release: (value: string) => void = () => undefined;
    const slow = new Promise<string>((resolve) => {
      release = resolve;
    });
    const pending = loadResource('screen:customers', () => slow, { tags: ['customers'] });
    invalidateResourceTag('customers');
    release('antigo');
    await pending;

    expect(peekResource('screen:customers')).toBeNull();
  });

  it('serves a stale screen while a later load replaces it', async () => {
    vi.useFakeTimers();
    await loadResource('screen:products', () => Promise.resolve(['a']), { tags: ['products'] });
    vi.advanceTimersByTime(21_000);

    const peeked = peekResource<string[]>('screen:products');
    expect(peeked?.data).toEqual(['a']);
    expect(peeked?.fresh).toBe(false);

    const refreshed = loadResource('screen:products', () => Promise.resolve(['b']), {
      tags: ['products'],
    });
    await vi.runAllTimersAsync();
    await expect(refreshed).resolves.toEqual(['b']);
    expect(peekResource<string[]>('screen:products')?.data).toEqual(['b']);
  });
});
