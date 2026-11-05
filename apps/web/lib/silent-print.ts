import { ApiError, apiFetch } from '@/lib/api';
import { imprimirCupomNfce, type DadosNfce, type VendaCupom } from '@/lib/impressao-service';

export type { DadosNfce };

let agentMissing = false;

function askLocalAgent(text: string): Promise<boolean> {
  if (agentMissing || typeof WebSocket === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (printed: boolean) => {
      if (settled) return;
      settled = true;
      if (!printed) agentMissing = true;
      resolve(printed);
    };
    const timer = window.setTimeout(() => finish(false), 700);
    let socket: WebSocket;
    try {
      socket = new WebSocket('ws://127.0.0.1:8181');
    } catch {
      window.clearTimeout(timer);
      finish(false);
      return;
    }
    socket.onopen = () => socket.send(JSON.stringify({ text }));
    socket.onmessage = (event) => {
      window.clearTimeout(timer);
      try {
        const body = JSON.parse(String(event.data)) as { printed?: boolean };
        socket.close();
        finish(body.printed === true);
      } catch {
        finish(false);
      }
    };
    socket.onerror = () => {
      window.clearTimeout(timer);
      socket.close();
      finish(false);
    };
  });
}

interface Slip extends VendaCupom {
  plainText?: string;
  issuerName?: string | null;
  fiscalNumber?: string | null;
  fiscalProtocol?: string | null;
  systemName?: string | null;
}

function vendaFromSlip(slip: Slip): VendaCupom {
  return {
    issuerName: slip.issuerName,
    number: slip.number,
    items: slip.items ?? [],
    total: slip.total ?? 0,
    payments: slip.payments,
    changeAmount: slip.changeAmount,
  };
}

function dadosFromSlip(slip: Slip, dadosNfce?: DadosNfce): DadosNfce | null {
  const [series, number] = (slip.fiscalNumber ?? '').split('/');
  const merged: DadosNfce = {
    series: dadosNfce?.series || series || null,
    number: dadosNfce?.number || number || null,
    protocol: dadosNfce?.protocol || slip.fiscalProtocol,
    accessKey: dadosNfce?.accessKey,
    contingency: dadosNfce?.contingency,
    authorized: dadosNfce?.authorized,
  };
  if (!merged.series && !merged.number && !merged.accessKey) return null;
  return merged;
}

function nomeQz(systemName: string | null | undefined): string | null {
  const name = systemName?.trim();
  if (!name || name.includes(':')) return null;
  return name;
}

export async function spoolReceipt(
  orderId: string,
  dadosNfce?: DadosNfce,
): Promise<{ printed: boolean; where: string | null }> {
  let slip: Slip | null = null;
  try {
    slip = await apiFetch<Slip>(`printing/sales/${encodeURIComponent(orderId)}?kind=RECEIPT`);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
  const dados = slip ? dadosFromSlip(slip, dadosNfce) : dadosNfce ?? null;
  if (slip && dados) {
    const impressora = nomeQz(slip.systemName);
    try {
      await imprimirCupomNfce(vendaFromSlip(slip), dados, impressora);
      return { printed: true, where: impressora ?? 'ImpressoraTermica' };
    } catch {
      // QZ Tray ausente: segue para o agente local ou para a impressora de rede.
    }
  }
  try {
    if (slip?.plainText && (await askLocalAgent(slip.plainText))) {
      return { printed: true, where: 'o agente deste caixa' };
    }
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
  try {
    const result = await apiFetch<{ printed: boolean; systemName: string }>(
      `printing/sales/${encodeURIComponent(orderId)}/print?kind=RECEIPT`,
      { method: 'POST' },
    );
    return { printed: result.printed, where: result.systemName };
  } catch (error) {
    if (error instanceof ApiError && (error.status === 409 || error.status === 400)) {
      return { printed: false, where: null };
    }
    throw error;
  }
}
