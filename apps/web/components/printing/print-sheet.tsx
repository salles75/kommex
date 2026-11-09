'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { ApiError, apiFetch } from '@/lib/api';
import { spoolReceipt } from '@/lib/silent-print';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { describeFailure } from '@/lib/failure';

export interface PrintSheetData {
  kind: string;
  title: string;
  paper: string;
  copies: number;
  printerName: string | null;
  systemName?: string | null;
  issuerName: string;
  issuerDocument: string | null;
  issuerAddress: string | null;
  customerName: string | null;
  customerDocument: string | null;
  number: string | null;
  issuedAt: string;
  items: Array<{
    name: string;
    sku: string | null;
    quantity: number;
    unitPrice: number;
    discountAmount: number;
    lineTotal: number;
  }>;
  discountTotal: number;
  surchargeTotal?: number;
  operatorName?: string | null;
  total: number;
  payments: Array<{ method: string; amount: number }>;
  changeAmount: number;
  fiscalStatus: string | null;
  fiscalNumber: string | null;
  fiscalProtocol: string | null;
  note: string;
}

const PAYMENT_ROWS = [
  ['Dinheiro', 'CASH'],
  ['Cartão débito', 'DEBIT'],
  ['Cartão crédito', 'CARD'],
  ['Cheque', 'CHEQUE'],
  ['Pix', 'PIX'],
] as const;

function formatSlipDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return formatDate(value);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

function paymentRows(payments: Array<{ method: string; amount: number }>) {
  const known = new Set<string>(PAYMENT_ROWS.map(([, method]) => method));
  const rows: Array<{ label: string; amount: number }> = PAYMENT_ROWS.map(([label, method]) => ({
    label,
    amount: payments.filter((payment) => payment.method === method).reduce((sum, payment) => sum + payment.amount, 0),
  }));
  for (const payment of payments) {
    if (!known.has(payment.method)) {
      rows.push({ label: payment.method === 'STORE_CREDIT' ? 'Crédito da loja' : payment.method, amount: payment.amount });
    }
  }
  return rows;
}

export function PrintSheet({
  document,
  saleId,
  kind,
}: {
  document: PrintSheetData;
  saleId?: string;
  kind?: 'RECEIPT' | 'INVOICE';
}): React.ReactNode {
  const [printing, setPrinting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);
  const thermal = document.paper !== 'A4';
  const width = document.paper === 'THERMAL_58' ? '58mm' : document.paper === 'A4' ? '190mm' : '80mm';
  const pageSize = document.paper === 'A4' ? 'A4' : `${width} auto`;
  const copies = Math.min(Math.max(document.copies || 1, 1), 5);
  return (
    <div>
      <style>{`
        @page { size: ${pageSize}; margin: 4mm; }
        .print-sheet { width: ${width}; }
        .print-sheet + .print-sheet { break-before: page; }
        .print-sheet, .print-sheet * { overflow-wrap: anywhere; word-break: break-word; }
        @media print {
          aside, header, nav, .print-toolbar { display: none !important; }
          .lg\\:pl-64, .lg\\:pl-\\[84px\\] { padding-left: 0 !important; }
          main { max-width: none !important; padding: 0 !important; overflow: visible !important; }
          .print-sheet { width: auto; height: auto; }
        }
      `}</style>
      <div className="print-toolbar mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">
            {document.systemName
              ? `Vinculada a ${document.systemName}.`
              : document.printerName
                ? `Perfil ${document.printerName}. Vincule a impressora USB para imprimir direto.`
                : 'Nenhuma impressora vinculada. O navegador pede o equipamento.'}
          </p>
          {notice ? <InlineAlert tone="success">{notice}</InlineAlert> : null}
          {printError ? <InlineAlert tone="danger">{printError}</InlineAlert> : null}
        </div>
        <Button
          type="button"
          disabled={printing}
          onClick={() => {
            setPrinting(true);
            setNotice(null);
            setPrintError(null);
            void (async () => {
              if (saleId && kind === 'RECEIPT') {
                const printed = await spoolReceipt(saleId);
                if (printed.printed) {
                  setNotice(`Nota enviada para ${printed.where}.`);
                  return;
                }
              }
              if (document.systemName && saleId && kind) {
                await apiFetch(`printing/sales/${encodeURIComponent(saleId)}/print?kind=${kind}`, {
                  method: 'POST',
                });
                setNotice(`Nota enviada para ${document.systemName}.`);
                return;
              }
              window.print();
            })()
              .catch((caught: unknown) =>
                setPrintError(describeFailure(caught, 'Não foi possível imprimir.'),)
              )
              .finally(() => setPrinting(false));
          }}
        >
          {printing ? 'Enviando...' : document.systemName ? 'Imprimir na impressora' : 'Imprimir'}
        </Button>
      </div>
      {Array.from({ length: copies }, (_, copy) => (
        <article key={copy} className={`print-sheet mx-auto bg-white p-2 text-black ${thermal ? 'font-mono text-xs' : 'text-sm'}`}>
          <header className={thermal ? 'text-center' : 'border-b pb-3'}>
            <h1 className={thermal ? 'text-sm font-bold' : 'text-xl font-semibold'}>{document.issuerName}</h1>
            {document.issuerDocument ? <p>CNPJ {document.issuerDocument}</p> : null}
            {document.issuerAddress ? <p>{document.issuerAddress}</p> : null}
            {thermal ? (
              <p className="mt-2 flex justify-between gap-3 text-left font-bold">
                <span>{document.number ? `Venda Nº ${document.number}` : document.title}</span>
                <span>
                  {formatSlipDate(document.issuedAt)}
                  {copies > 1 ? ` · Via ${copy + 1}/${copies}` : ''}
                </span>
              </p>
            ) : (
              <>
                <p className="mt-2 font-bold">{document.title}</p>
                <p>
                  {document.number ? `Nº ${document.number} · ` : ''}
                  {formatDate(document.issuedAt)}
                  {copies > 1 ? ` · Via ${copy + 1}/${copies}` : ''}
                </p>
              </>
            )}
          </header>
          {document.customerName ? (
            <p className="mt-3">
              {thermal ? 'Cliente: ' : 'Cliente '}
              {document.customerName}
              {document.customerDocument ? ` · ${document.customerDocument}` : ''}
            </p>
          ) : thermal ? null : (
            <p className="mt-3">Consumidor</p>
          )}
          {thermal ? (
            <div className="mt-3 border-t border-dashed border-black pt-2">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-2 text-[10px] font-bold uppercase">
                <span>Descrição</span>
                <span className="text-right">Vl un</span>
                <span className="text-right">Qtd</span>
                <span className="text-right">Sub total</span>
              </div>
              <ul className="mt-1 space-y-2">
                {document.items.map((item, index) => (
                  <li key={`${item.name}-${index}`} className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-2">
                    <span>{item.name}</span>
                    <span className="whitespace-nowrap text-right tabular-nums">{formatCurrency(item.unitPrice)}</span>
                    <span className="whitespace-nowrap text-right tabular-nums">{formatNumber(item.quantity)}</span>
                    <span className="whitespace-nowrap text-right tabular-nums">{formatCurrency(item.lineTotal)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <table className="mt-4 w-full border-collapse text-left">
              <thead>
                <tr className="border-b">
                  <th className="py-1">Produto</th>
                  <th className="py-1">Qtd</th>
                  <th className="py-1">Unitário</th>
                  <th className="py-1 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {document.items.map((item, index) => (
                  <tr key={`${item.sku ?? item.name}-${index}`} className="border-b">
                    <td className="max-w-0 py-1">
                      {item.name}
                      {item.sku ? <span className="block text-xs">{item.sku}</span> : null}
                    </td>
                    <td>{formatNumber(item.quantity)}</td>
                    <td>{formatCurrency(item.unitPrice)}</td>
                    <td className="text-right">{formatCurrency(item.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <footer className="mt-3 space-y-1 border-t border-black pt-2">
            <p className="flex justify-between gap-3">
              <span>Total compra</span>
              <span className="tabular-nums">
                {formatCurrency(document.total + document.discountTotal - (document.surchargeTotal ?? 0))}
              </span>
            </p>
            <p className="flex justify-between gap-3">
              <span>Desconto</span>
              <span className="tabular-nums">{formatCurrency(document.discountTotal)}</span>
            </p>
            <p className="flex justify-between gap-3">
              <span>Acréscimo</span>
              <span className="tabular-nums">{formatCurrency(document.surchargeTotal ?? 0)}</span>
            </p>
            <p className="flex justify-between gap-3 font-bold">
              <span>Total pagar</span>
              <span className="tabular-nums">{formatCurrency(document.total)}</span>
            </p>
            <p className="pt-1 font-bold">Formas de pagamentos</p>
            {paymentRows(document.payments).map((payment) => (
              <p key={payment.label} className="flex justify-between gap-3">
                <span>{payment.label}</span>
                <span className="tabular-nums">{payment.amount > 0 ? formatCurrency(payment.amount) : ''}</span>
              </p>
            ))}
            <p className="flex justify-between gap-3">
              <span>Troco</span>
              <span className="tabular-nums">{formatCurrency(document.changeAmount)}</span>
            </p>
            {document.operatorName ? (
              <p className="pt-1">Operador: {document.operatorName}</p>
            ) : null}
            {thermal ? <p className="pt-2 text-center font-bold">{document.title}</p> : null}
            {document.fiscalNumber || document.fiscalProtocol ? (
              <p>
                Fiscal {document.fiscalNumber ?? ''} {document.fiscalStatus ?? ''}{' '}
                {document.fiscalProtocol ? `protocolo ${document.fiscalProtocol}` : ''}
              </p>
            ) : null}
            <p className="pt-2">{document.note}</p>
          </footer>
        </article>
      ))}
    </div>
  );
}
