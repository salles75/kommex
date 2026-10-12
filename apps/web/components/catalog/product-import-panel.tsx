'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Modal } from '@/components/ui/modal';
import { ApiError, apiFetch } from '@/lib/api';
import { downloadBase64, fileToBase64 } from '@/lib/download';

export function ProductImportPanel({
  onImported,
}: {
  onImported: (message: string) => Promise<void>;
}): React.ReactNode {
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function downloadTemplate() {
    setDownloading(true);
    setFailure(null);
    try {
      const file = await apiFetch<{ fileName: string; contentBase64: string }>('products/import-template');
      downloadBase64(file.fileName, file.contentBase64);
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível baixar o modelo.');
    } finally {
      setDownloading(false);
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    if (file.size > 1_500_000) {
      setFailure('A planilha passa de 1,5 MB.');
      return;
    }
    setUploading(true);
    setFailure(null);
    try {
      const contentBase64 = await fileToBase64(file);
      const result = await apiFetch<{ created: number }>('products/import', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, contentBase64 }),
      });
      setOpen(false);
      await onImported(
        `${result.created} produto(s) cadastrado(s). Detalhes fiscais e medidas ficam na edição.`,
      );
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível importar a planilha.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Importar planilha
      </Button>
      <Modal
        open={open}
        title="Cadastrar produtos por planilha"
        description="Nome, tipo, situação, categoria, unidade, preços e código de barras. O saldo de estoque não entra por aqui."
        onClose={() => setOpen(false)}
        footer={
          <Button variant="secondary" onClick={() => setOpen(false)} disabled={downloading || uploading}>
            Fechar
          </Button>
        }
      >
        <div className="space-y-4">
          {failure ? <InlineAlert>{failure}</InlineAlert> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={downloading || uploading} onClick={() => void downloadTemplate()}>
              {downloading ? 'Baixando...' : 'Baixar modelo'}
            </Button>
            <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold">
              {uploading ? 'Importando...' : 'Enviar Excel'}
              <input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                disabled={downloading || uploading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  void upload(file);
                }}
              />
            </label>
          </div>
          <p className="text-sm text-muted">
            Tipo e situação são listas: Produto ou Serviço, À venda ou Fora de venda. NCM, peso e medidas continuam na edição de cada produto.
          </p>
        </div>
      </Modal>
    </>
  );
}
