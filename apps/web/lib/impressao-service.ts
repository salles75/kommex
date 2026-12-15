export const IMPRESSORA_TERMICA = 'ImpressoraTermica';

const WIDTH = 48;

export interface VendaCupom {
  issuerName?: string | null;
  number?: string | null;
  items: Array<{ name: string; quantity: number; lineTotal: number }>;
  total: number;
  payments?: Array<{ method: string; amount: number }>;
  changeAmount?: number;
}

export interface DadosNfce {
  accessKey?: string | null;
  number?: number | string | null;
  series?: string | null;
  protocol?: string | null;
  contingency?: boolean;
  authorized?: boolean;
}

const INIT = '\x1b\x40';
const CODEPAGE = '\x1b\x74\x02';
const CENTER = '\x1b\x61\x01';
const LEFT = '\x1b\x61\x00';
const BOLD_ON = '\x1b\x45\x01';
const BOLD_OFF = '\x1b\x45\x00';
const CUT = '\x1d\x56\x00';

const METHODS: Record<string, string> = {
  CASH: 'Dinheiro',
  PIX: 'Pix',
  CARD: 'Cartao de credito',
  DEBIT: 'Cartao de debito',
  STORE_CREDIT: 'Credito da loja',
};

function money(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

function rule(): string {
  return '-'.repeat(WIDTH);
}

function columns(left: string, right: string): string {
  const room = Math.max(WIDTH - right.length - 1, 1);
  return `${left.slice(0, room)} ${right}`.slice(0, WIDTH);
}

function keyLines(accessKey: string): string[] {
  const digits = accessKey.replace(/\D/g, '');
  const groups = digits.replace(/(.{4})/g, '$1 ').trim();
  const lines: string[] = [];
  for (let index = 0; index < groups.length; index += WIDTH) {
    lines.push(groups.slice(index, index + WIDTH));
  }
  return lines;
}

export function montarCupomNfce(venda: VendaCupom, dadosNfce: DadosNfce): string {
  const lines = [
    INIT,
    CODEPAGE,
    CENTER,
    BOLD_ON,
    (venda.issuerName || 'DANFE NFC-e').slice(0, WIDTH),
    BOLD_OFF,
    'DANFE NFC-e',
    LEFT,
    rule(),
  ];
  if (dadosNfce.contingency && !dadosNfce.authorized) {
    lines.push(BOLD_ON, 'EMITIDA EM CONTINGENCIA OFFLINE', 'PENDENTE DE TRANSMISSAO A SEFAZ', BOLD_OFF);
  }
  if (venda.number) lines.push(`Venda ${venda.number}`);
  lines.push(rule());
  for (const item of venda.items) {
    lines.push(item.name.slice(0, WIDTH));
    lines.push(columns(`  ${money(item.quantity)} x`, money(item.lineTotal)));
  }
  lines.push(rule(), BOLD_ON, columns('TOTAL', money(venda.total)), BOLD_OFF);
  for (const payment of venda.payments ?? []) {
    if (payment.amount <= 0) continue;
    lines.push(columns(METHODS[payment.method] ?? payment.method, money(payment.amount)));
  }
  if ((venda.changeAmount ?? 0) > 0) lines.push(columns('Troco', money(venda.changeAmount ?? 0)));
  lines.push(rule());
  const series = dadosNfce.series?.trim();
  const number = dadosNfce.number == null || dadosNfce.number === '' ? '' : String(dadosNfce.number).padStart(9, '0');
  if (series || number) lines.push(`NFC-e serie ${series || '-'}  numero ${number || '-'}`);
  if (dadosNfce.protocol) lines.push(`Protocolo ${dadosNfce.protocol}`.slice(0, WIDTH));
  if (dadosNfce.accessKey) {
    lines.push('Chave de acesso');
    lines.push(...keyLines(dadosNfce.accessKey));
  }
  lines.push('', '', '', CUT);
  return lines.join('\n');
}

type QzTray = {
  websocket: {
    isActive: () => boolean;
    connect: (options?: { retries?: number; delay?: number }) => Promise<null>;
  };
  configs: {
    create: (printer: string, options?: { encoding?: string }) => unknown;
  };
  print: (config: unknown, data: unknown[]) => Promise<void>;
  printers: {
    find: (query?: string) => Promise<string | string[]>;
  };
};

export const QZ_AUSENTE =
  'O QZ Tray do Kommex não respondeu. Ele é instalado e aberto junto com o sistema. Confira o ícone na bandeja e procure de novo.';

let qzMissing = false;

function prepararLna(): void {
  const alvo = window as Window & {
    lna?: { detectLna?: (address: string, abrir: (address: string) => Promise<unknown>) => Promise<unknown> };
  };
  if (typeof alvo.lna?.detectLna === 'function') return;
  alvo.lna = {
    detectLna(address, abrir) {
      return abrir(address);
    },
  };
}

async function loadQz(): Promise<QzTray> {
  prepararLna();
  const imported = (await import('qz-tray')) as { default?: QzTray };
  return imported.default ?? (imported as QzTray);
}

function wait(ms: number): Promise<never> {
  return new Promise((_, reject) => {
    window.setTimeout(() => reject(new Error('QZ Tray não respondeu.')), ms);
  });
}

export async function listarImpressorasQz(): Promise<string[]> {
  if (typeof window === 'undefined') throw new Error(QZ_AUSENTE);
  try {
    const qz = await loadQz();
    if (!qz.websocket.isActive()) {
      await Promise.race([qz.websocket.connect({ retries: 0, delay: 0 }), wait(1500)]);
    }
    qzMissing = false;
    const found = await qz.printers.find();
    const names = Array.isArray(found) ? found : found ? [String(found)] : [];
    return names.map((name) => name.trim()).filter(Boolean);
  } catch {
    qzMissing = true;
    throw new Error(QZ_AUSENTE);
  }
}

export async function imprimirCupomNfce(
  venda: VendaCupom,
  dadosNfce: DadosNfce,
  impressora?: string | null,
): Promise<void> {
  if (qzMissing || typeof window === 'undefined') throw new Error('QZ Tray indisponível.');
  const destino = impressora?.trim() || IMPRESSORA_TERMICA;
  try {
    const qz = await loadQz();
    if (!qz.websocket.isActive()) {
      try {
        await Promise.race([qz.websocket.connect({ retries: 0, delay: 0 }), wait(900)]);
      } catch (error) {
        qzMissing = true;
        throw error;
      }
    }
    const config = qz.configs.create(destino, { encoding: 'Cp850' });
    await qz.print(config, [{ type: 'raw', format: 'plain', data: montarCupomNfce(venda, dadosNfce) }]);
  } catch (error) {
    throw error instanceof Error ? error : new Error('QZ Tray indisponível.');
  }
}
