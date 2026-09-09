'use client';

import { Save } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { FormAside, FormSection, SectionIndex } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { apiFetch, normalizeLocations } from '@/lib/api';
import { optionalNumber, optionalText, type ProductPayload } from '@/lib/form-utils';
import { formatNumber } from '@/lib/format';
import type { ProductView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

const sections = [
  { id: 'identificacao', label: 'Identificação' },
  { id: 'precos', label: 'Preços' },
  { id: 'estoque', label: 'Estoque' },
  { id: 'fiscal', label: 'Fiscal' },
  { id: 'logistica', label: 'Logística' },
  { id: 'observacoes', label: 'Observações' },
];

const units: Array<NonNullable<ProductPayload['unit']>> = [
  'UN',
  'PC',
  'CX',
  'KG',
  'G',
  'L',
  'ML',
  'M',
  'M2',
  'M3',
];

export function ProductForm({ product }: { product?: ProductView }): React.ReactNode {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [minimumStockMode, setMinimumStockMode] = useState<'AUTOMATIC' | 'MANUAL'>(
    product?.minimumStockMode ?? 'AUTOMATIC',
  );
  const locationsLoader = useCallback(
    async () => normalizeLocations(await apiFetch('inventory/locations')),
    [],
  );
  const { data: locations } = useResource(locationsLoader);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const sku = String(form.get('sku') ?? '').trim();
    const price = optionalNumber(form.get('price'));
    const nextErrors: Record<string, string> = {};
    if (name.length < 2) nextErrors.name = 'Informe ao menos 2 caracteres.';
    if (price === undefined || price < 0) nextErrors.price = 'Informe um preço válido.';
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      setError('Revise os campos destacados antes de salvar.');
      return;
    }

    const status = String(form.get('status') ?? 'ACTIVE') as NonNullable<ProductPayload['status']>;
    const input: ProductPayload = {
      kind: String(form.get('kind') ?? 'PRODUCT') as NonNullable<ProductPayload['kind']>,
      sku: sku || undefined,
      barcode: optionalText(form.get('barcode')),
      name,
      description: optionalText(form.get('description')),
      category: optionalText(form.get('category')),
      brand: optionalText(form.get('brand')),
      unit: String(form.get('unit') ?? 'UN') as NonNullable<ProductPayload['unit']>,
      costPrice: optionalNumber(form.get('costPrice')),
      price: price!,
      minimumPrice: optionalNumber(form.get('minimumPrice')),
      maxDiscountPercent: optionalNumber(form.get('maxDiscountPercent')),
      wholesalePrice: optionalNumber(form.get('wholesalePrice')),
      trackStock: form.get('trackStock') === 'on',
      maximumStock: optionalNumber(form.get('maximumStock')),
      ncm: optionalText(form.get('ncm')),
      cest: optionalText(form.get('cest')),
      originCode: optionalText(form.get('originCode')),
      taxRate: optionalNumber(form.get('taxRate')),
      grossWeight: optionalNumber(form.get('grossWeight')),
      netWeight: optionalNumber(form.get('netWeight')),
      dimensionsLength: optionalNumber(form.get('dimensionsLength')),
      dimensionsWidth: optionalNumber(form.get('dimensionsWidth')),
      dimensionsHeight: optionalNumber(form.get('dimensionsHeight')),
      notes: optionalText(form.get('notes')),
      status,
      active: status === 'ACTIVE',
    };
    if (product || minimumStockMode === 'MANUAL') {
      input.minimumStockMode = minimumStockMode;
      input.minimumStock =
        minimumStockMode === 'MANUAL' ? optionalNumber(form.get('minimumStock')) : null;
    }
    const coverageDays = optionalNumber(form.get('coverageDays'));
    if (coverageDays !== undefined) input.coverageDays = coverageDays;
    const storageType = optionalText(form.get('storageType')) as ProductPayload['storageType'];
    if (storageType || product) input.storageType = storageType ?? null;
    const preferredLocationId = optionalText(form.get('preferredLocationId'));
    if (preferredLocationId || product) input.preferredLocationId = preferredLocationId ?? null;

    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await apiFetch<{ id?: string }>(
        product ? `products/${encodeURIComponent(product.id)}` : 'products',
        { method: product ? 'PATCH' : 'POST', body: JSON.stringify(input) },
      );
      const id = product?.id ?? result?.id;
      router.push(id ? `/produtos/${encodeURIComponent(id)}` : '/produtos');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível salvar o produto.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {error ? (
        <div className="mb-5">
          <InlineAlert>{error}</InlineAlert>
        </div>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[12rem_minmax(0,1fr)_20rem]">
        <SectionIndex items={sections} />
        <div className="space-y-6">
          <FormSection
            id="identificacao"
            title="Identificação"
            description="Informações principais do catálogo."
          >
            <Field id="product-kind" label="Tipo" required>
              <Select id="product-kind" name="kind" defaultValue={product?.kind ?? 'PRODUCT'}>
                <option value="PRODUCT">Produto</option>
                <option value="SERVICE">Serviço</option>
              </Select>
            </Field>
            <Field id="product-status" label="Status" required>
              <Select id="product-status" name="status" defaultValue={product?.status ?? 'ACTIVE'}>
                <option value="ACTIVE">Ativo</option>
                <option value="INACTIVE">Inativo</option>
              </Select>
            </Field>
            <Field id="product-name" label="Nome" required error={fieldErrors.name}>
              <Input id="product-name" name="name" defaultValue={product?.name} required />
            </Field>
            <Field
              id="product-sku"
              label="Código / Referência"
              hint="SKU interno da loja. Se vazio no cadastro, o sistema gera automaticamente."
              error={fieldErrors.sku}
            >
              <Input
                id="product-sku"
                name="sku"
                defaultValue={product?.sku ?? product?.code ?? ''}
                placeholder="Ex.: 1001, CAM-P-AZUL"
              />
            </Field>
            <Field id="product-barcode" label="Código de barras">
              <Input
                id="product-barcode"
                name="barcode"
                inputMode="numeric"
                defaultValue={product?.barcode ?? ''}
              />
            </Field>
            <Field id="product-unit" label="Unidade" required>
              <Select id="product-unit" name="unit" defaultValue={product?.unit ?? 'UN'}>
                {units.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="product-category" label="Categoria">
              <Input id="product-category" name="category" defaultValue={product?.category ?? ''} />
            </Field>
            <Field id="product-brand" label="Marca">
              <Input id="product-brand" name="brand" defaultValue={product?.brand ?? ''} />
            </Field>
            <div className="sm:col-span-2">
              <Field id="product-description" label="Descrição">
                <Textarea
                  id="product-description"
                  name="description"
                  defaultValue={product?.description ?? ''}
                />
              </Field>
            </div>
          </FormSection>

          <FormSection
            id="precos"
            title="Preços"
            description="Valores comerciais enviados à API para validação."
          >
            <Field id="product-cost" label="Preço de custo">
              <Input
                id="product-cost"
                name="costPrice"
                type="number"
                min="0"
                step="0.01"
                defaultValue={product?.costPrice ?? ''}
              />
            </Field>
            <Field id="product-price" label="Preço de venda" required error={fieldErrors.price}>
              <Input
                id="product-price"
                name="price"
                type="number"
                min="0"
                step="0.01"
                defaultValue={product?.price ?? ''}
                required
              />
            </Field>
            <Field id="product-minimum-price" label="Preço mínimo">
              <Input
                id="product-minimum-price"
                name="minimumPrice"
                type="number"
                min="0"
                step="0.01"
                defaultValue={product?.minimumPrice ?? ''}
              />
            </Field>
            <Field
              id="product-max-discount"
              label="Desconto máximo (%)"
              hint="Teto de desconto para vendedor. Vazio = 0%."
            >
              <Input
                id="product-max-discount"
                name="maxDiscountPercent"
                type="number"
                min="0"
                max="100"
                step="0.01"
                defaultValue={product?.maxDiscountPercent ?? ''}
              />
            </Field>
            <Field id="product-wholesale-price" label="Preço de atacado">
              <Input
                id="product-wholesale-price"
                name="wholesalePrice"
                type="number"
                min="0"
                step="0.01"
                defaultValue={product?.wholesalePrice ?? ''}
              />
            </Field>
          </FormSection>

          <FormSection
            id="estoque"
            title="Estoque"
            description="O mínimo automático usa a venda dos últimos 30 dias. Você pode fixar um valor manual quando precisar."
          >
            <label className="flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm font-medium sm:col-span-2">
              <input
                name="trackStock"
                type="checkbox"
                defaultChecked={product?.trackStock ?? true}
                className="size-4 accent-primary"
              />
              Controlar estoque deste item
            </label>
            <Field id="product-min-mode" label="Estoque mínimo" required>
              <Select
                id="product-min-mode"
                value={minimumStockMode}
                onChange={(event) =>
                  setMinimumStockMode(event.target.value === 'MANUAL' ? 'MANUAL' : 'AUTOMATIC')
                }
              >
                <option value="AUTOMATIC">Automático pelas vendas</option>
                <option value="MANUAL">Manual</option>
              </Select>
            </Field>
            {minimumStockMode === 'AUTOMATIC' ? (
              <Field
                id="product-coverage-days"
                label="Dias de cobertura"
                hint="Padrão: 14 dias. Opcional."
              >
                <Input
                  id="product-coverage-days"
                  name="coverageDays"
                  type="number"
                  min="1"
                  max="365"
                  step="1"
                  defaultValue={product?.coverageDays ?? ''}
                />
              </Field>
            ) : (
              <Field id="product-minimum-stock" label="Quantidade mínima">
                <Input
                  id="product-minimum-stock"
                  name="minimumStock"
                  type="number"
                  min="0"
                  step="0.001"
                  defaultValue={product?.minimumStock ?? ''}
                />
              </Field>
            )}
            {product && minimumStockMode === 'AUTOMATIC' ? (
              <p className="rounded-lg bg-surface-subtle p-3 text-sm text-muted sm:col-span-2">
                Sugestão atual: {formatNumber(product.suggestedMinimumStock ?? 0)} com média de{' '}
                {formatNumber(product.averageDailySales ?? 0)} un/dia. Itens sem venda recente não
                geram alerta.
              </p>
            ) : null}
            <Field id="product-maximum-stock" label="Estoque máximo">
              <Input
                id="product-maximum-stock"
                name="maximumStock"
                type="number"
                min="0"
                step="0.001"
                defaultValue={product?.maximumStock ?? ''}
              />
            </Field>
            <Field
              id="product-storage-type"
              label="Tipo de estocagem"
              hint="Opcional. Usado para sugerir o endereço no recebimento."
            >
              <Select
                id="product-storage-type"
                name="storageType"
                defaultValue={product?.storageType ?? ''}
              >
                <option value="">Sugerir pelo giro</option>
                <option value="PICKING">Picking</option>
                <option value="GENERAL">Geral</option>
                <option value="BULK">Armazenagem</option>
                <option value="RECEIVING">Recebimento</option>
                <option value="QUARANTINE">Quarentena</option>
                <option value="RETURNS">Devoluções</option>
                <option value="COLD">Refrigerado</option>
                <option value="HIGH_VALUE">Alto valor</option>
              </Select>
            </Field>
            <Field
              id="product-location"
              label="Local preferido"
              hint="Opcional. Cadastre endereços em Estoque → Localizações."
            >
              <Select
                id="product-location"
                name="preferredLocationId"
                defaultValue={product?.preferredLocationId ?? ''}
              >
                <option value="">Sem local fixo</option>
                {(locations ?? []).map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.code} — {location.name} ({location.warehouseName})
                  </option>
                ))}
              </Select>
            </Field>
          </FormSection>

          <FormSection
            id="fiscal"
            title="Fiscal"
            description="Classificações informativas; confirme-as com sua assessoria fiscal."
          >
            <Field id="product-ncm" label="NCM">
              <Input id="product-ncm" name="ncm" defaultValue={product?.ncm ?? ''} />
            </Field>
            <Field id="product-cest" label="CEST">
              <Input id="product-cest" name="cest" defaultValue={product?.cest ?? ''} />
            </Field>
            <Field id="product-origin" label="Código de origem">
              <Input
                id="product-origin"
                name="originCode"
                defaultValue={product?.originCode ?? ''}
              />
            </Field>
            <Field id="product-tax-rate" label="Alíquota (%)">
              <Input
                id="product-tax-rate"
                name="taxRate"
                type="number"
                min="0"
                step="0.01"
                defaultValue={product?.taxRate ?? ''}
              />
            </Field>
          </FormSection>

          <FormSection
            id="logistica"
            title="Logística"
            description="Pesos em kg e dimensões conforme padrão da operação."
          >
            <Field id="product-gross-weight" label="Peso bruto">
              <Input
                id="product-gross-weight"
                name="grossWeight"
                type="number"
                min="0"
                step="0.001"
                defaultValue={product?.grossWeight ?? ''}
              />
            </Field>
            <Field id="product-net-weight" label="Peso líquido">
              <Input
                id="product-net-weight"
                name="netWeight"
                type="number"
                min="0"
                step="0.001"
                defaultValue={product?.netWeight ?? ''}
              />
            </Field>
            <Field id="product-length" label="Comprimento">
              <Input
                id="product-length"
                name="dimensionsLength"
                type="number"
                min="0"
                step="0.01"
                defaultValue={product?.dimensionsLength ?? ''}
              />
            </Field>
            <Field id="product-width" label="Largura">
              <Input
                id="product-width"
                name="dimensionsWidth"
                type="number"
                min="0"
                step="0.01"
                defaultValue={product?.dimensionsWidth ?? ''}
              />
            </Field>
            <Field id="product-height" label="Altura">
              <Input
                id="product-height"
                name="dimensionsHeight"
                type="number"
                min="0"
                step="0.01"
                defaultValue={product?.dimensionsHeight ?? ''}
              />
            </Field>
          </FormSection>

          <FormSection id="observacoes" title="Observações">
            <div className="sm:col-span-2">
              <Field id="product-notes" label="Notas internas">
                <Textarea
                  id="product-notes"
                  name="notes"
                  className="min-h-32"
                  defaultValue={product?.notes ?? ''}
                />
              </Field>
            </div>
          </FormSection>
        </div>
        <FormAside title="Resumo do cadastro">
          <p>O código / referência é o SKU da loja. Deixe em branco para gerar automaticamente.</p>
          <p>
            Estoque mínimo automático cobre cerca de 14 dias de venda, com um fator de segurança.
          </p>
          <p>
            Localização e tipo de estocagem são opcionais; o recebimento sugere o endereço quando
            existirem cadastros.
          </p>
        </FormAside>
      </div>
      <div className="sticky bottom-0 z-20 mt-6 border-t bg-background/95 py-3 backdrop-blur">
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" asChild>
            <Link href={product ? `/produtos/${product.id}` : '/produtos'}>Cancelar</Link>
          </Button>
          <Button type="submit" disabled={submitting}>
            <Save className="size-4" />
            {submitting ? 'Salvando...' : product ? 'Salvar alterações' : 'Cadastrar produto'}
          </Button>
        </div>
      </div>
    </form>
  );
}
