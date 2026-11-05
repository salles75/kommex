'use client';

import { useEffect, useRef } from 'react';

export interface RetailHotkeys {
  onSearch?: () => void;
  onHold?: () => void;
  onPay?: () => void;
  onClose?: () => void;
  onCancel?: () => void;
}

export function useRetailHotkeys(handlers: RetailHotkeys): void {
  const latest = useRef(handlers);
  latest.current = handlers;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      const run = (action: (() => void) | undefined) => {
        if (!action) return;
        event.preventDefault();
        action();
      };
      if (event.key === 'F1') run(latest.current.onSearch);
      if (event.key === 'F7') run(latest.current.onHold);
      if (event.key === 'F8') run(latest.current.onPay);
      if (event.key === 'F10') run(latest.current.onClose);
      if (event.key === 'Escape') run(latest.current.onCancel);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
