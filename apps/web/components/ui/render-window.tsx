'use client';

import { useEffect, useRef, useState } from 'react';

const WINDOW_SIZE = 80;

export function useRenderWindow<T>(items: readonly T[], size = WINDOW_SIZE): {
  visible: readonly T[];
  sentinel: React.ReactNode;
} {
  const [limit, setLimit] = useState(size);
  const [tracked, setTracked] = useState(items);
  if (tracked !== items) {
    setTracked(items);
    setLimit(size);
  }

  const visible = items.length > limit ? items.slice(0, limit) : items;
  const hasMore = visible.length < items.length;
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((current) => current + size);
        }
      },
      { rootMargin: '480px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, size, visible.length]);

  return {
    visible,
    sentinel: hasMore ? <div ref={sentinelRef} className="h-px w-full" aria-hidden="true" /> : null,
  };
}
