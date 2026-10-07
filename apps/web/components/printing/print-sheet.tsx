'use client';

import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';

export interface PrintSheetData {
  kind: string;
  title: string;
  paper: string;
  copies: number;
  printerName: string | null;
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
  total: number;
  payments: Array<{ method: string; amount: number }>;
  changeAmount: number;
  fiscalStatus: string | null;
  fiscalNumber: string | null;
  fiscalProtocol: string | null;
  note: string;
}

const METHODS: Record<string, string> = {
  CASH: 'Dinheiro',
  PIX: 'PIX',
  CARD: 'Cartão',
  STORE_CREDIT: 'Crédito da loja',
};

export function PrintSheet({ document }: { document: PrintSheetData }): React.ReactNode {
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
        @media print {
          aside, header, nav, .print-toolbar { display: none !important; }
          .lg\\:pl-64 { padding-left: 0 !important; }
          main { max-width: none !important; padding: 0 !important; }
          .print-sheet { width: auto; }
        }
      `}</style>
      <div className="print-toolbar mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {document.printerName ? `Perfil ${document.printerName}. ` : 'Nenhuma impressora padrão. '}
          O navegador pede o equipamento na hora de imprimir.
        </p>
        <Button type="button" onClick={() => window.print()}>
          Imprimir
        </Button>
      </div>
      {Array.from({ length: copies }, (_, copy) => (
        <article key={copy} className={`print-sheet mx-auto bg-white p-2 text-black ${thermal ? 'font-mono text-xs' : 'text-sm'}`}>
          <header className={thermal ? 'text-center' : 'border-b pb-3'}>
            <h1 className={thermal ? 'text-sm font-bold' : 'text-xl font-semibold'}>{document.issuerName}</h1>
            {document.issuerDocument ? <p>CNPJ {document.issuerDocument}</p> : null}
            {document.issuerAddress ? <p>{document.issuerAddress}</p> : null}
            <p className="mt-2 font-bold">{document.title}</p>
            <p>
              {document.number ? `Nº ${document.number} · ` : ''}
              {formatDate(document.issuedAt)}
              {copies > 1 ? ` · Via ${copy + 1}/${copies}` : ''}
            </p>
          </header>
          {document.customerName ? (
            <p className="mt-3">
              {thermal ? 'Cliente: ' : 'Cliente '}
              {document.customerName}
              {document.customerDocument ? ` · ${document.customerDocument}` : ''}
            </p>
          ) : (
            <p className="mt-3">Consumidor</p>
          )}
          {thermal ? (
            <ul className="mt-3 space-y-2 border-t border-dashed border-black pt-2">
              {document.items.map((item, index) => (
                <li key={`${item.name}-${index}`}>
                  <p>{item.name}</p>
                  <p className="flex justify-between gap-2">
                    <span>
                      {formatNumber(item.quantity)} x {formatCurrency(item.unitPrice)}
                    </span>
                    <span>{formatCurrency(item.lineTotal)}</span>
                  </p>
                </li>
              ))}
            </ul>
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
                    <td className="py-1">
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
            {document.discountTotal > 0 ? (
              <p className="flex justify-between">
                <span>Desconto</span>
                <span>{formatCurrency(document.discountTotal)}</span>
              </p>
            ) : null}
            <p className="flex justify-between font-bold">
              <span>Total</span>
              <span>{formatCurrency(document.total)}</span>
            </p>
            {document.payments.map((payment, index) => (
              <p key={`${payment.method}-${index}`} className="flex justify-between">
                <span>{METHODS[payment.method] ?? payment.method}</span>
                <span>{formatCurrency(payment.amount)}</span>
              </p>
            ))}
            {document.changeAmount > 0 ? (
              <p className="flex justify-between">
                <span>Troco</span>
                <span>{formatCurrency(document.changeAmount)}</span>
              </p>
            ) : null}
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
