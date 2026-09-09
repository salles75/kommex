'use client';

import { Save } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

import { FormAside, FormSection } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/fields';
import { InlineAlert } from '@/components/ui/feedback';
import { apiFetch } from '@/lib/api';
import type { CreatePriceListRequest, UpdatePriceListRequest } from '@/lib/contract-types';
import { optionalNumber } from '@/lib/form-utils';
import type { PriceListKind, PriceListView, ProductView } from '@/lib/types';

export function PriceListForm({
  priceList,
  products,
}: {
  priceList?: PriceListView;
  products: ProductView[];
}): React.ReactNode {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (priceList?.items ?? []).map((item) => [item.productId, String(item.price)]),
    ),
  );

  const visibleProducts = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return products.filter(
      (product) =>
        !term ||
        [product.name, product.sku, product.barcode]
          .filter(Boolean)
          .some((value) => value?.toLocaleLowerCase('pt-BR').includes(term)),
    );
  }, [products, search]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const items = Object.entries(prices)
      .map(([productId, value]) => ({ productId, price: Number(value.replace(',', '.')) }))
      .filter(
        (item) =>
          Number.isFinite(item.price) &&
          item.price >= 0 &&
          String(prices[item.productId]).trim() !== '',
      );
    const input: CreatePriceListRequest | UpdatePriceListRequest = {
      code: String(form.get('code') ?? '').trim() || undefined,
      name: String(form.get('name') ?? '').trim(),
      kind: String(form.get('kind') ?? 'RETAIL') as PriceListKind,
      validFrom: String(form.get('validFrom') ?? '').trim() || null,
      validTo: String(form.get('validTo') ?? '').trim() || null,
      isDefault: form.get('isDefault') === 'on',
      maxDiscountPercent: optionalNumber(form.get('maxDiscountPercent')) ?? null,
      status: String(form.get('status') ?? 'ACTIVE') as 'ACTIVE' | 'INACTIVE',
      items,
    };

    try {
      if (priceList) {
        await apiFetch(`pricing/lists/${encodeURIComponent(priceList.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        });
        router.push(`/precos/${priceList.id}`);
      } else {
        const created = (await apiFetch('pricing/lists', {
          method: 'POST',
          body: JSON.stringify(input),
        })) as { id: string };
        router.push(`/precos/${created.id}`);
      }
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Não foi possível salvar a lista de preço.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-6">
        {error ? <InlineAlert>{error}</InlineAlert> : null}
        <FormSection
          id="identificacao"
          title="Identificação"
          description="A lista vale para a organização atual e pode ser atribuída a clientes."
        >
          <Field id="price-list-name" label="Nome" required>
            <Input id="price-list-name" name="name" required defaultValue={priceList?.name ?? ''} />
          </Field>
          <Field id="price-list-code" label="Código">
            <Input id="price-list-code" name="code" defaultValue={priceList?.code ?? ''} />
          </Field>
          <Field id="price-list-kind" label="Tipo" required>
            <Select id="price-list-kind" name="kind" defaultValue={priceList?.kind ?? 'RETAIL'}>
              <option value="RETAIL">Varejo</option>
              <option value="WHOLESALE">Atacado</option>
              <option value="PROMOTIONAL">Promocional</option>
            </Select>
          </Field>
          <Field id="price-list-status" label="Situação" required>
            <Select
              id="price-list-status"
              name="status"
              defaultValue={priceList?.status ?? 'ACTIVE'}
            >
              <option value="ACTIVE">Ativa</option>
              <option value="INACTIVE">Inativa</option>
            </Select>
          </Field>
          <Field
            id="price-list-max-discount"
            label="Desconto máximo (%)"
            hint="Vazio = sem desconto extra para vendedores."
          >
            <Input
              id="price-list-max-discount"
              name="maxDiscountPercent"
              type="number"
              min="0"
              max="100"
              step="0.01"
              defaultValue={priceList?.maxDiscountPercent ?? ''}
            />
          </Field>
          <Field id="price-list-from" label="Vigência inicial">
            <Input
              id="price-list-from"
              name="validFrom"
              type="date"
              defaultValue={priceList?.validFrom ?? ''}
            />
          </Field>
          <Field id="price-list-to" label="Vigência final">
            <Input
              id="price-list-to"
              name="validTo"
              type="date"
              defaultValue={priceList?.validTo ?? ''}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              name="isDefault"
              defaultChecked={priceList?.isDefault}
              className="size-4 rounded border-border"
            />
            Definir como lista padrão da organização
          </label>
        </FormSection>

        <FormSection
          id="itens"
          title="Preços por produto"
          description="Informe apenas os produtos desta lista. Os demais continuam usando o preço do cadastro."
        >
          <div className="sm:col-span-2">
            <Field id="price-search" label="Buscar produto">
              <Input
                id="price-search"
                type="search"
                placeholder="Nome ou SKU"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </Field>
            <div className="mt-4 divide-y rounded-lg border">
              {visibleProducts.length ? (
                visibleProducts.map((product) => (
                  <div
                    key={product.id}
                    className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_10rem] sm:items-center"
                  >
                    <div>
                      <p className="font-medium">{product.name}</p>
                      <p className="text-xs text-muted">
                        {product.sku ?? 'SKU não informado'} · cadastro {product.price ?? 0}
                      </p>
                    </div>
                    <Input
                      aria-label={`Preço de ${product.name}`}
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      placeholder="Preço da lista"
                      value={prices[product.id] ?? ''}
                      onChange={(event) =>
                        setPrices((current) => ({ ...current, [product.id]: event.target.value }))
                      }
                    />
                  </div>
                ))
              ) : (
                <p className="p-4 text-sm text-muted">Nenhum produto ativo encontrado.</p>
              )}
            </div>
          </div>
        </FormSection>
      </div>

      <FormAside title="Como a lista é aplicada">
        <p>
          Na venda, a API usa esta lista quando ela é informada, está atribuída ao cliente ou é a
          padrão da organização. Se o produto não estiver na lista, vale o preço do cadastro.
        </p>
        <p>Apenas OWNER e ADMIN podem criar ou alterar listas de preço.</p>
        <div className="flex flex-col gap-2 pt-2">
          <Button type="submit" disabled={submitting}>
            <Save className="size-4" />
            {submitting ? 'Salvando...' : priceList ? 'Salvar lista' : 'Criar lista'}
          </Button>
          <Button variant="secondary" asChild>
            <Link href={priceList ? `/precos/${priceList.id}` : '/precos'}>Cancelar</Link>
          </Button>
        </div>
      </FormAside>
    </form>
  );
}
