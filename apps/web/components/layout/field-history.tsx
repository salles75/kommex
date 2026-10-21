'use client';

import { useEffect } from 'react';

function forget(form: HTMLFormElement): void {
  if (form.querySelector('input[type="password"]')) return;
  if (form.getAttribute('autocomplete') !== 'off') form.setAttribute('autocomplete', 'off');
}

export function FieldHistory(): null {
  useEffect(() => {
    const scan = (root: ParentNode) => {
      root.querySelectorAll('form').forEach((form) => {
        if (form instanceof HTMLFormElement) forget(form);
      });
    };
    scan(document);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (node instanceof HTMLFormElement) forget(node);
          else if (node instanceof HTMLElement) scan(node);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
