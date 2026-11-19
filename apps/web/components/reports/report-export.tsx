'use client';

import { IconFileSpreadsheet, IconFileTypePdf } from '@tabler/icons-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { downloadBase64 } from '@/lib/download';
import { describeFailure } from '@/lib/failure';

export function ReportExport({
  path,
  query,
}: {
  path: 'sales' | 'stock' | 'abc';
  query: Record<string, string | undefined>;
}): React.ReactNode {
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function download(format: 'xlsx' | 'pdf') {
    setBusy(format);
    setFailure(null);
    const params = new URLSearchParams({ format });
    Object.entries(query).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    try {
      const file = await apiFetch<{ fileName: string; contentType: string; contentBase64: string }>(
        `reports/${path}/export?${params.toString()}`,
      );
      downloadBase64(file.fileName, file.contentBase64, file.contentType);
    } catch (error) {
      setFailure(describeFailure(error, 'Não foi possível exportar o relatório.'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col items-stretch gap-1 sm:items-end">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy != null} onClick={() => void download('xlsx')}>
          <IconFileSpreadsheet className="size-4" aria-hidden="true" />
          {busy === 'xlsx' ? 'Gerando Excel…' : 'Excel'}
        </Button>
        <Button variant="secondary" disabled={busy != null} onClick={() => void download('pdf')}>
          <IconFileTypePdf className="size-4" aria-hidden="true" />
          {busy === 'pdf' ? 'Gerando PDF…' : 'PDF'}
        </Button>
      </div>
      {failure ? <p className="max-w-xs text-right text-xs text-danger">{failure}</p> : null}
    </div>
  );
}
