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
  { id: 'pdv.back', key: 'Esc', scope: 'pdv', label: 'Esc', description: 'Voltar à busca' },
  { id: 'pdv.cashChange', key: 'Alt+1', scope: 'pdv', label: 'Alt+1', description: 'Dinheiro com troco' },
  { id: 'pdv.cashExact', key: 'Alt+2', scope: 'pdv', label: 'Alt+2', description: 'Dinheiro sem troco' },
  { id: 'pdv.pix', key: 'Alt+3', scope: 'pdv', label: 'Alt+3', description: 'Pix' },
  { id: 'pdv.credit', key: 'Alt+4', scope: 'pdv', label: 'Alt+4', description: 'Cartão de crédito' },
  { id: 'pdv.debit', key: 'Alt+5', scope: 'pdv', label: 'Alt+5', description: 'Cartão de débito' },
  { id: 'pdv.hold', key: 'Alt+e', scope: 'pdv', label: 'Alt+E', description: 'Espera' },
  { id: 'pdv.note', key: 'Alt+n', scope: 'pdv', label: 'Alt+N', description: 'Emitir nota ao caixa' },
  { id: 'pdv.customerAlt', key: 'Alt+c', scope: 'pdv', label: 'Alt+C', description: 'Cliente' },
  { id: 'pdv.warehouse', key: 'Alt+d', scope: 'pdv', label: 'Alt+D', description: 'Depósito' },
  { id: 'pdv.repeat', key: 'Ctrl+r', scope: 'pdv', label: 'Ctrl+R', description: 'Repetir o último item' },
  { id: 'pdv.undo', key: 'Ctrl+z', scope: 'pdv', label: 'Ctrl+Z', description: 'Desfazer o último lançamento' },
  { id: 'pdv.pending', key: 'Alt+p', scope: 'pdv', label: 'Alt+P', description: 'Pendências de sincronização' },
  { id: 'pdv.sound', key: 'Alt+m', scope: 'pdv', label: 'Alt+M', description: 'Silenciar o som' },
  { id: 'pdv.keypad', key: 'Alt+k', scope: 'pdv', label: 'Alt+K', description: 'Ocultar o teclado numérico' },
  { id: 'pdv.up', key: 'ArrowUp', scope: 'pdv', label: '↑', description: 'Item anterior na grade' },
  { id: 'pdv.down', key: 'ArrowDown', scope: 'pdv', label: '↓', description: 'Próximo item na grade' },
  { id: 'pdv.plus', key: '+', scope: 'pdv', label: '+', description: 'Aumenta a quantidade do item' },
  { id: 'pdv.minus', key: '-', scope: 'pdv', label: '−', description: 'Diminui a quantidade do item' },
  { id: 'pdv.delete', key: 'Delete', scope: 'pdv', label: 'Del', description: 'Tirar o item selecionado' },
  { id: 'pdv.lineDiscount', key: 'd', scope: 'pdv', label: 'D', description: 'Desconto do item' },
  { id: 'pdv.launch', key: 'Enter', scope: 'pdv', label: 'Enter', description: 'Lançar e voltar à busca' },
];

const ALWAYS = /^(F\d{1,2}|Esc|Enter|Ctrl\+.+|Alt\+.+)$/;

export function atalhoDispara(code: string, typing: boolean): boolean {
  if (ALWAYS.test(code)) return true;
  return !typing;
}

const GRADE = /^(ArrowUp|ArrowDown|\+|-|Delete|d|D)$/;
const COMBINACAO = /^(F\d{1,2}|Esc|Ctrl\+.+|Alt\+.+)$/;

export function teclaSegueOControle(code: string, target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object' || !('tagName' in target)) return false;
  if (COMBINACAO.test(code)) return false;
  const el = target as HTMLElement;
  const tag = el.tagName;
  if (tag === 'SELECT' || tag === 'TEXTAREA') return code === 'Enter';
  if (tag === 'BUTTON' || tag === 'A') {
    if (code === 'Enter' || GRADE.test(code) || /^[a-zA-Z]$/.test(code)) return true;
    return false;
  }
  if (tag === 'INPUT' || el.isContentEditable) {
    if (code !== 'Enter') return false;
    const label = el.getAttribute('aria-label') ?? '';
    const doFluxo =
      el.id === 'pdv-qty' ||
      el.id === 'pdv-price' ||
      el.id === 'pdv-cash' ||
      el.id === 'pdv-card' ||
      el.id === 'pdv-card-nsu' ||
      el.id === 'pdv-pix' ||
      label.startsWith('Quantidade de ') ||
      label.startsWith('Desconto de ');
    return !doFluxo;
  }
  if (GRADE.test(code) && !el.id.startsWith('pdv-linha-')) return true;
  return false;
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
  if (event.key === 'Add') return '+';
  if (event.key === 'Subtract') return '-';
  if (event.key === 'Enter' || event.key.startsWith('Arrow') || event.key === 'Delete') return event.key;
  if (event.key.length === 1) return event.key;
  return null;
}
