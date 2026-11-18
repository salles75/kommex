'use client';

import { IconBell, IconX } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ApiError, apiFetch } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { describeFailure } from '@/lib/failure';

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export function NotificationBell(): React.ReactNode {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [failure, setFailure] = useState<string | null>(null);

  async function load() {
    try {
      const rows = await apiFetch<NotificationItem[]>('notifications');
      setItems(Array.isArray(rows) ? rows : []);
      setFailure(null);
    } catch (error) {
      setFailure(describeFailure(error, 'Não foi possível ler as notificações.'));
    }
  }

  useEffect(() => {
    const started = window.setTimeout(() => {
      void load();
    }, 0);
    const timer = window.setInterval(() => {
      void load();
    }, 30_000);
    return () => {
      window.clearTimeout(started);
      window.clearInterval(timer);
    };
  }, []);

  const unread = items.filter((item) => item.readAt == null).length;

  useEffect(() => {
    if (!open) return;
    function close(event: MouseEvent): void {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next) return;
    try {
      await apiFetch('notifications/read', { method: 'POST' });
      await load();
    } catch (error) {
      setFailure(describeFailure(error, 'Não foi possível atualizar as notificações.'));
    }
  }

  async function clear() {
    try {
      await apiFetch('notifications', { method: 'DELETE' });
      setItems([]);
      setFailure(null);
    } catch (error) {
      setFailure(describeFailure(error, 'Não foi possível limpar as notificações.'));
    }
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className="relative grid size-10 place-items-center rounded-xl text-muted hover:bg-surface-subtle hover:text-foreground"
        aria-label={unread > 0 ? `Notificações, ${unread} sem ler` : 'Notificações'}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => void toggle()}
      >
        <IconBell className="size-5" />
        {unread > 0 ? (
          <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-on-primary">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          id={panelId}
          className="absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-border bg-surface p-3 shadow-card"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Notificações</p>
            <div className="flex items-center gap-1">
              <Button type="button" variant="secondary" disabled={items.length === 0} onClick={() => void clear()}>
                Limpar
              </Button>
              <button
                type="button"
                className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-subtle"
                aria-label="Fechar notificações"
                onClick={() => setOpen(false)}
              >
                <IconX className="size-4" />
              </button>
            </div>
          </div>
          {failure ? <p className="mb-2 text-sm text-danger">{failure}</p> : null}
          {items.length === 0 ? (
            <p className="px-1 py-4 text-sm text-muted">Nenhuma notificação.</p>
          ) : (
            <ul className="max-h-80 space-y-2 overflow-y-auto">
              {items.map((item) => (
                <li key={item.id} className="rounded-lg bg-surface-subtle px-3 py-2">
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="mt-1 text-sm text-muted">{item.body}</p>
                  <p className="mt-1 text-xs text-muted">{formatDate(item.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
