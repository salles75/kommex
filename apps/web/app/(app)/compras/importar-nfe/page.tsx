'use client';

import { IconFileUpload } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { InventoryNav } from '@/components/layout/inventory-nav';
import { Button } from '@/components/ui/button';
import { InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { apiFetch, normalizeNfePreview } from '@/lib/api';
import { createIdempotencyKey } from '@/lib/idempotency';
import { formatCurrency, formatNumber } from '@/lib/format';
import { loadActiveWarehouses, warehouseResource } from '@/lib/screen-data';
import type { NfePreviewView, WarehouseView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

export default function ImportNfePage(): React.ReactNode {
  const router = useRouter();
  const importNfe = usePermission('purchases.nfe.import');
  const [xml, setXml] = useState('');
  const [fileName, setFileName] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [createMissingSupplier, setCreateMissingSupplier] = useState(true);
  const [createMissingProducts, setCreateMissingProducts] = useState(true);
  const [updateExistingBySku, setUpdateExistingBySku] = useState(true);
  const [preview, setPreview] = useState<NfePreviewView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<'preview' | 'import' | null>(null);
  const loader = useCallback(() => loadActiveWarehouses(), []);
  const { data: warehouses } = useResource(loader, warehouseResource);

  async function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setPreview(null);
    setXml(await file.text());
  }

  async function runPreview() {
    if (!importNfe.allowed) return;
    setWorking('preview');
    setError(null);
    try {
      const result = normalizeNfePreview(
        await apiFetch('purchases/nfe/preview', {
          method: 'POST',
          body: JSON.stringify({ xml }),
        }),
      );
      setPreview(result);
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível ler o XML da NF-e.'));
    } finally {
      setWorking(null);
    }
  }

  async function runImport() {
    if (!importNfe.allowed) return;
    setWorking('import');
    setError(null);
    try {
      const created = (await apiFetch<{ id: string }>('purchases/nfe/import', {
        method: 'POST',
        body: JSON.stringify({
          xml,
          warehouseId,
          idempotencyKey: createIdempotencyKey(),
          createMissingSupplier,
          createMissingProducts,
          updateExistingBySku,
        }),
      })) as { id?: string };
      router.push(created.id ? `/compras/${created.id}` : '/compras');
      router.refresh();
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível importar a NF-e.'));
    } finally {
      setWorking(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Importar NF-e"
        description="Leia o XML do fornecedor. O mesmo código (SKU) atualiza o cadastro; um código novo cadastra o produto. A quantidade da nota soma no estoque."
      />
      <InventoryNav />
      {!importNfe.allowed ? (
        <p className="text-sm text-muted">Sua função não importa NF-e de compra.</p>
      ) : (
      <>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Card className="p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Arquivo da nota</h2>
          <p className="mt-1 text-sm text-muted">
            Use o XML enviado pelo fornecedor. A conferência acontece antes de qualquer movimento de
            estoque.
          </p>
          <div className="mt-5 grid gap-5">
            <Field id="nfe-file" label="XML da NF-e" required>
              <input
                id="nfe-file"
                type="file"
                accept=".xml,text/xml,application/xml"
                className="min-h-11 w-full rounded-lg border px-3 py-2 text-sm"
                onChange={onFile}
              />
              {fileName ? <p className="mt-2 text-xs text-muted">{fileName}</p> : null}
            </Field>
            <Field id="nfe-warehouse" label="Depósito de entrada" required>
              <Select
                id="nfe-warehouse"
                value={warehouseId}
                onChange={(event) => setWarehouseId(event.target.value)}
              >
                <option value="">Selecione o depósito</option>
                {(warehouses ?? []).map((warehouse: WarehouseView) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={createMissingSupplier}
                onChange={(event) => setCreateMissingSupplier(event.target.checked)}
              />
              Cadastrar fornecedor se o CNPJ ainda não existir
            </label>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={createMissingProducts}
                onChange={(event) => setCreateMissingProducts(event.target.checked)}
              />
              Cadastrar produtos não encontrados (código da NF vira o código da loja)
            </label>
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-primary"
                checked={updateExistingBySku}
                onChange={(event) => setUpdateExistingBySku(event.target.checked)}
              />
              <span>
                Se o código (SKU) já existe, atualiza o cadastro e soma a quantidade no estoque.
                <span className="mt-1 block text-muted">
                  Entram o nome, a unidade, o NCM, o código de barras e o custo da nota. O preço de
                  venda do item que já existe permanece. A quantidade soma no depósito escolhido.
                </span>
              </span>
            </label>
            {error ? <InlineAlert>{error}</InlineAlert> : null}
            <div className="flex flex-wrap gap-2">
              <Button onClick={runPreview} disabled={!xml || working !== null} aria-busy={working === 'preview'}>
                <IconFileUpload className="size-4" />
                {working === 'preview' ? 'Lendo XML...' : 'Conferir XML'}
              </Button>
              <Button variant="secondary" asChild>
                <Link href="/compras">Voltar às compras</Link>
              </Button>
            </div>
          </div>
        </Card>
        <Card className="h-fit border-primary/30 bg-primary-soft p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Como funciona</h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <p>1. O sistema lê emitente, chave e itens da NF-e.</p>
            <p>2. O mesmo código (SKU) reconhece o produto que já existe. Código novo vira cadastro.</p>
            <p>3. Com a opção ligada, a quantidade da nota soma no estoque do depósito.</p>
          </div>
        </Card>
      </div>

      {working === 'preview' ? <LoadingState label="Interpretando XML..." compact /> : null}

      {preview ? (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b p-5">
            <div>
              <h2 className="text-lg font-semibold">
                NF-e {preview.number}/{preview.series}
              </h2>
              <p className="mt-1 text-sm text-muted">Chave {preview.accessKey}</p>
            </div>
            <Badge tone={preview.alreadyImported ? 'warning' : 'success'}>
              {preview.alreadyImported ? 'Já importada' : 'Nova nota'}
            </Badge>
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted">Fornecedor da nota</p>
              <p className="mt-1 font-medium">{preview.supplier.name}</p>
              <p className="text-sm text-muted">{preview.supplier.document}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted">Cadastro Kommex</p>
              <p className="mt-1 font-medium">
                {preview.supplier.matched
                  ? preview.supplier.supplierName
                  : createMissingSupplier
                    ? 'Será cadastrado na importação'
                    : 'Não encontrado'}
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3 font-semibold">Código NF</th>
                  <th className="px-5 py-3 font-semibold">Descrição</th>
                  <th className="px-5 py-3 font-semibold">Vínculo</th>
                  <th className="px-5 py-3 text-right font-semibold">Qtd</th>
                  <th className="px-5 py-3 text-right font-semibold">Custo</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {preview.items.map((item) => (
                  <tr key={item.itemNumber}>
                    <td className="px-5 py-4 font-mono">{item.sku}</td>
                    <td className="px-5 py-4">
                      {item.name}
                      {item.barcode ? (
                        <span className="mt-1 block text-xs text-muted">{item.barcode}</span>
                      ) : null}
                    </td>
                    <td className="px-5 py-4">
                      <Badge tone={item.match === 'NONE' ? 'warning' : 'success'}>
                        {item.match === 'SKU' && updateExistingBySku
                          ? 'Atualizar pelo código'
                          : item.match === 'NONE'
                            ? createMissingProducts
                              ? 'Novo cadastro'
                              : 'Sem vínculo'
                            : item.productName}
                      </Badge>
                    </td>
                    <td className="px-5 py-4 text-right tabular-nums">
                      {formatNumber(item.quantity)}
                    </td>
                    <td className="px-5 py-4 text-right">{formatCurrency(item.unitCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-3 border-t p-5 sm:flex-row sm:justify-end">
            <Button
              onClick={runImport}
              disabled={
                working !== null ||
                !warehouseId ||
                preview.alreadyImported ||
                (!createMissingProducts && preview.unmatchedCount > 0)
              }
            >
              {working === 'import'
                ? 'Importando...'
                : updateExistingBySku
                  ? 'Importar e lançar estoque'
                  : 'Gerar compra em rascunho'}
            </Button>
          </div>
        </Card>
      ) : null}
      </>
      )}
    </div>
  );
}
