'use client';

import { useParams } from 'next/navigation';

import { PdfFrame } from '@/components/printing/pdf-frame';

export default function FiscalPrintPage(): React.ReactNode {
  const { id } = useParams<{ id: string }>();
  return <PdfFrame title="Nota fiscal" src={`/api/print/fiscal/${encodeURIComponent(id)}`} backHref="/vendas" />;
}
