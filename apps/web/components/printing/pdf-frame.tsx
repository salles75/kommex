'use client';

import Link from 'next/link';
import { useRef } from 'react';

import { Button } from '@/components/ui/button';

export function PdfFrame({
  src,
  title,
  backHref,
}: {
  src: string;
  title: string;
  backHref: string;
}): React.ReactNode {
  const frame = useRef<HTMLIFrameElement>(null);
  const printed = useRef(false);

  function printDocument() {
    frame.current?.contentWindow?.focus();
    frame.current?.contentWindow?.print();
  }

  return (
    <div className="space-y-4">
      <div className="print-toolbar flex flex-wrap items-center justify-between gap-3">
        <Button variant="secondary" asChild>
          <Link href={backHref}>Voltar</Link>
        </Button>
        <Button type="button" onClick={printDocument}>
          Imprimir
        </Button>
      </div>
      <iframe
        ref={frame}
        title={title}
        src={src}
        className="h-[80vh] w-full rounded-xl border border-border bg-white"
        onLoad={() => {
          if (printed.current) return;
          printed.current = true;
          printDocument();
        }}
      />
    </div>
  );
}
