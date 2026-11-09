'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { apiFetch, normalizeProducts } from '@/lib/api';
import { bulkPutProdutos, hydrateProdutos, listProdutos } from '@/lib/pdv-catalog';
import type { ProductView } from '@/lib/types';
import { describeFailure } from '@/lib/failure';

export function useSincronismo(): {
  products: ProductView[];
  syncing: boolean;
  failure: string | null;
  sync: () => Promise<void>;
} {
  const [products, setProducts] = useState<ProductView[]>(() => [...listProdutos()]);
  const [syncing, setSyncing] = useState(() => listProdutos().length === 0);
  const [failure, setFailure] = useState<string | null>(null);
  const run = useRef(0);

  const sync = useCallback(async () => {
    const token = ++run.current;
    let local = [...listProdutos()];
    try {
      const hydrated = await hydrateProdutos();
      local = hydrated;
      if (run.current === token && hydrated.length) setProducts(hydrated);
    } catch {
      local = [...listProdutos()];
    }
    if (run.current !== token) return;
    setSyncing(true);
    setFailure(null);
    try {
      const active = normalizeProducts(await apiFetch('products')).filter((product) => product.active);
      if (run.current !== token) return;
      await bulkPutProdutos(active);
      if (run.current !== token) return;
      setProducts(active);
    } catch (error) {
      if (run.current === token && !local.length) {
        setFailure(describeFailure(error, 'Não foi possível sincronizar o catálogo.'));
      }
    } finally {
      if (run.current === token) setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void sync();
    return () => {
      run.current += 1;
    };
  }, [sync]);

  return { products, syncing, failure, sync };
}
