'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import {
  loadResource,
  readResourceSnapshot,
  resourceIsFresh,
  subscribeResource,
  tagsFromKey,
  type ResourceCacheRef,
} from '@/lib/resource-cache';

export function useResource<T>(
  loader: () => Promise<T>,
  cache?: string | ResourceCacheRef,
): {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
} {
  const cacheKey = cache == null ? null : typeof cache === 'string' ? cache : cache.key;
  const tagsIdentity =
    cache != null && typeof cache !== 'string' && cache.tags ? cache.tags.join('\0') : '';
  const entry = useSyncExternalStore(
    subscribeResource,
    () => (cacheKey ? readResourceSnapshot(cacheKey) : null),
    () => null,
  );
  const [local, setLocal] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const forceRef = useRef(false);

  const reload = useCallback(() => {
    forceRef.current = true;
    setError(null);
    setReloadToken((value) => value + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const force = forceRef.current;
    forceRef.current = false;
    const tags = tagsIdentity ? tagsIdentity.split('\0') : cacheKey ? tagsFromKey(cacheKey) : undefined;
    const hit = cacheKey ? readResourceSnapshot(cacheKey) : null;
    if (cacheKey && resourceIsFresh(hit) && !force) return;

    const request =
      cacheKey && tags ? loadResource(cacheKey, loader, { force, tags }) : loader();

    request
      .then((value) => {
        if (!active) return;
        if (!cacheKey) setLocal(value);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : 'Não foi possível carregar os dados.');
      });

    return () => {
      active = false;
    };
  }, [cacheKey, loader, reloadToken, tagsIdentity]);

  const data = cacheKey ? (entry ? (entry.data as T) : null) : local;
  const loading = cacheKey ? entry == null && error == null : data == null && error == null;
  return { data, error, loading, reload };
}
