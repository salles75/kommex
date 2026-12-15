export type ShortcutScope = 'global' | 'pdv' | 'modal' | 'grid' | 'cadastro';

export interface ShortcutDef {
  id: string;
  key: string;
  scope: ShortcutScope;
  label: string;
  description: string;
}

export const PDV_SHORTCUTS: ShortcutDef[] = [
  { id: 'pdv.help', key: 'F1', scope: 'pdv', label: 'F1', description: 'Ajuda' },
  { id: 'pdv.search', key: 'F2', scope: 'pdv', label: 'F2', description: 'Buscar produto' },
  { id: 'pdv.customer', key: 'F3', scope: 'pdv', label: 'F3', description: 'Cliente' },
  { id: 'pdv.discount', key: 'F4', scope: 'pdv', label: 'F4', description: 'Desconto' },
  { id: 'pdv.remove', key: 'F5', scope: 'pdv', label: 'F5', description: 'Tirar item' },
  { id: 'pdv.quantity', key: 'F6', scope: 'pdv', label: 'F6', description: 'Quantidade' },
  { id: 'pdv.reprint', key: 'F7', scope: 'pdv', label: 'F7', description: 'Reimprimir' },
  { id: 'pdv.drawer', key: 'F8', scope: 'pdv', label: 'F8', description: 'Sangria' },
  { id: 'pdv.cancel', key: 'F9', scope: 'pdv', label: 'F9', description: 'Cancelar venda' },
  { id: 'pdv.pay', key: 'F10', scope: 'pdv', label: 'F10', description: 'Pagamento' },
  { id: 'pdv.cash', key: 'F12', scope: 'pdv', label: 'F12', description: 'Caixa' },
  { id: 'pdv.back', key: 'Esc', scope: 'pdv', label: 'Esc', description: 'Voltar' },
];

const ALWAYS = /^(F\d{1,2}|Esc|Enter|Ctrl\+.+|Alt\+.+)$/;

export function atalhoDispara(code: string, typing: boolean): boolean {
  if (ALWAYS.test(code)) return true;
  return !typing;
}

export function codigoDaTecla(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): string | null {
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    return `Ctrl+${key}`;
  }
  if (event.altKey && event.key.length === 1) return `Alt+${event.key.toLowerCase()}`;
  if (event.key === 'Escape') return 'Esc';
  if (/^F\d{1,2}$/.test(event.key)) return event.key;
  if (event.key === 'Enter' || event.key.startsWith('Arrow') || event.key === 'Delete') return event.key;
  if (event.key.length === 1) return event.key;
  return null;
}
