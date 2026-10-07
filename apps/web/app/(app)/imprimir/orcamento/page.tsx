'use client';

import { useEffect, useState } from 'react';

import { InlineAlert } from '@/components/ui/feedback';
import { PrintSheet, type PrintSheetData } from '@/components/printing/print-sheet';

export default function QuotePrintPage(): React.ReactNode {
  const [document, setDocument] = useState<PrintSheetData | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const raw = sessionStorage.getItem('kommex-quote-print');
      if (!raw) {
        setMissing(true);
        return;
      }
      try {
        setDocument(JSON.parse(raw) as PrintSheetData);
      } catch {
        setMissing(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  if (missing) {
    return <InlineAlert tone="danger">Gere o orçamento no PDV para imprimir.</InlineAlert>;
  }
  if (!document) return <p className="text-sm text-muted">Abrindo orçamento...</p>;
  return <PrintSheet document={document} />;
}
