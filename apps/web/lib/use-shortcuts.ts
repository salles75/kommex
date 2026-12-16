'use client';

import { useEffect, useId, useRef } from 'react';

import { atalhoDispara, codigoDaTecla, teclaSegueOControle, type ShortcutScope } from './shortcuts';

const PRIORITY: Record<ShortcutScope, number> = {
  global: 0,
  cadastro: 1,
  grid: 2,
  pdv: 3,
  modal: 4,
};

type Entry = {
  id: string;
  priority: number;
  seq: number;
  handlers: Record<string, () => void>;
};

const entries = new Map<string, Entry>();
let seq = 0;
let installed = false;

function typingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

function onKey(event: KeyboardEvent): void {
  if (event.repeat || event.defaultPrevented) return;
  const code = codigoDaTecla(event);
  if (!code || !atalhoDispara(code, typingTarget(event.target))) return;
  if (teclaSegueOControle(code, event.target)) return;
  const list = [...entries.values()];
  if (!list.length) return;
  const topPriority = Math.max(...list.map((entry) => entry.priority));
  const top = list.filter((entry) => entry.priority === topPriority).sort((a, b) => a.seq - b.seq);
  const owner = [...top].reverse().find((entry) => entry.handlers[code]) ?? top[top.length - 1];
  const handler = owner?.handlers[code];
  const blocked = list.some((entry) => entry.priority < topPriority && entry.handlers[code]);
  if (!handler && !blocked) return;
  event.preventDefault();
  handler?.();
}

function install(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', onKey);
}

export function useShortcuts(
  scope: ShortcutScope,
  handlers: Record<string, () => void>,
  enabled = true,
): void {
  const id = useId();
  const handlersRef = useRef(handlers);

  useEffect(() => {
    handlersRef.current = handlers;
    const entry = entries.get(id);
    if (entry) entry.handlers = handlers;
  });

  useEffect(() => {
    install();
    if (!enabled) {
      entries.delete(id);
      return;
    }
    entries.set(id, { id, priority: PRIORITY[scope], seq: ++seq, handlers: handlersRef.current });
    return () => {
      entries.delete(id);
    };
  }, [enabled, id, scope]);
}
