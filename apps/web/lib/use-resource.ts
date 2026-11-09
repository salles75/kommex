'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { describeFailure } from '@/lib/failure';
import { pageResumeGeneration, subscribePageResume } from '@/lib/page-resume';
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
  const resume = useSyncExternalStore(subscribePageResume, pageResumeGeneration, () => 0);
  const loaderRef = useRef(loader);
  const localRef = useRef<T | null>(null);
  const seenResume = useRef(resume);
  loaderRef.current = loader;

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
    const resumed = seenResume.current !== resume;
    seenResume.current = resume;
    const force = forceRef.current || resumed;
    forceRef.current = false;
    const tags = tagsIdentity ? tagsIdentity.split('\0') : cacheKey ? tagsFromKey(cacheKey) : undefined;
    const hit = cacheKey ? readResourceSnapshot(cacheKey) : null;
    if (cacheKey && resourceIsFresh(hit) && !force) return;

    const request =
      cacheKey && tags ? loadResource(cacheKey, () => loaderRef.current(), { force, tags }) : loaderRef.current();

    request
      .then((value) => {
        if (!active) return;
        if (!cacheKey) {
          localRef.current = value;
          setLocal(value);
        }
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        const visible = cacheKey ? readResourceSnapshot(cacheKey) : localRef.current;
        if (visible) return;
        setError(describeFailure(caught, 'Não foi possível carregar os dados.'));
      });

    return () => {
      active = false;
    };
  }, [cacheKey, entry, reloadToken, resume, tagsIdentity]);

  const data = cacheKey ? (entry ? (entry.data as T) : null) : local;
  const loading = data == null && error == null;
  return { data, error, loading, reload };
}
