'use client';

import { Save } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { FormAside, FormSection, SectionIndex } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { apiFetch, normalizePriceLists } from '@/lib/api';
import {
  maskCurrency,
  maskDocument,
  maskPhone,
  maskZipCode,
  optionalNumber,
  optionalText,
  parseCurrency,
  type CustomerPayload,
  unmask,
} from '@/lib/form-utils';
import { formatCurrency } from '@/lib/format';
import type { CustomerView } from '@/lib/types';
import { useResource } from '@/lib/use-resource';

const sections = [
  { id: 'identificacao', label: 'Identificação' },
  { id: 'contato', label: 'Contato' },
  { id: 'endereco', label: 'Endereço' },
  { id: 'comercial', label: 'Comercial e fiscal' },
  { id: 'observacoes', label: 'Observações' },
];

export function CustomerForm({ customer }: { customer?: CustomerView }): React.ReactNode {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const listsLoader = useCallback(
    async () => normalizePriceLists(await apiFetch('pricing/lists')),
    [],
  );
  const { data: priceLists } = useResource(listsLoader);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextErrors: Record<string, string> = {};
    const name = String(form.get('name') ?? '').trim();
    const email = optionalText(form.get('email'));
    const price = parseCurrency(String(form.get('creditLimit') ?? ''));
    if (name.length < 2) nextErrors.name = 'Informe ao menos 2 caracteres.';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      nextErrors.email = 'Informe um e-mail válido.';
    }
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      setError('Revise os campos destacados antes de salvar.');
      return;
    }

    const status = String(form.get('status') ?? 'ACTIVE') as NonNullable<CustomerPayload['status']>;
    const input: CustomerPayload = {
      code: optionalText(form.get('code')),
      kind: String(form.get('kind') ?? 'PERSON') as CustomerPayload['kind'],
      name,
      tradeName: optionalText(form.get('tradeName')),
      document: unmask(form.get('document')),
      stateRegistration: optionalText(form.get('stateRegistration')),
      municipalRegistration: optionalText(form.get('municipalRegistration')),
      taxPayerType: optionalText(form.get('taxPayerType')) as CustomerPayload['taxPayerType'],
      contactName: optionalText(form.get('contactName')),
      email,
      phone: unmask(form.get('phone')),
      mobile: unmask(form.get('mobile')),
      birthDate: optionalText(form.get('birthDate')),
      zipCode: unmask(form.get('zipCode')),
      street: optionalText(form.get('street')),
      number: optionalText(form.get('number')),
      complement: optionalText(form.get('complement')),
      district: optionalText(form.get('district')),
      city: optionalText(form.get('city')),
      state: optionalText(form.get('state'))?.toUpperCase(),
      country: optionalText(form.get('country')),
      creditLimit: price,
      paymentTermsDays: optionalNumber(form.get('paymentTermsDays')),
      priceListId: optionalText(form.get('priceListId')) ?? (customer ? null : undefined),
      notes: optionalText(form.get('notes')),
      status,
    };

    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await apiFetch<{ id?: string }>(
        customer ? `customers/${encodeURIComponent(customer.id)}` : 'customers',
        {
          method: customer ? 'PATCH' : 'POST',
          body: JSON.stringify(input),
        },
      );
      const id = customer?.id ?? result?.id;
      router.push(id ? `/clientes/${encodeURIComponent(id)}` : '/clientes');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível salvar o cliente.');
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
            description="Dados cadastrais e situação do cliente."
          >
            <Field id="customer-kind" label="Tipo" required>
              <Select
                id="customer-kind"
                name="kind"
                defaultValue={customer?.kind ?? 'PERSON'}
                required
              >
                <option value="PERSON">Pessoa física</option>
                <option value="COMPANY">Pessoa jurídica</option>
              </Select>
            </Field>
            <Field id="customer-status" label="Status" required>
              <Select
                id="customer-status"
                name="status"
                defaultValue={customer?.status ?? 'ACTIVE'}
                required
              >
                <option value="ACTIVE">Ativo</option>
                <option value="INACTIVE">Inativo</option>
                <option value="BLOCKED">Bloqueado</option>
              </Select>
            </Field>
            <Field
              id="customer-name"
              label="Nome ou razão social"
              required
              error={fieldErrors.name}
            >
              <Input
                id="customer-name"
                name="name"
                defaultValue={customer?.name}
                autoComplete="name"
                required
              />
            </Field>
            <Field id="customer-trade-name" label="Nome fantasia">
              <Input
                id="customer-trade-name"
                name="tradeName"
                defaultValue={customer?.tradeName ?? ''}
              />
            </Field>
            <Field
              id="customer-code"
              label="Código"
              hint="Use o código interno da sua operação, se houver."
            >
              <Input id="customer-code" name="code" defaultValue={customer?.code ?? ''} />
            </Field>
            <Field
              id="customer-document"
              label="CPF ou CNPJ"
              hint="A máscara é apenas visual; não substitui validação fiscal."
            >
              <Input
                id="customer-document"
                name="document"
                inputMode="numeric"
                defaultValue={maskDocument(customer?.document ?? '')}
                onChange={(event) => {
                  event.currentTarget.value = maskDocument(event.currentTarget.value);
                }}
              />
            </Field>
          </FormSection>

          <FormSection
            id="contato"
            title="Contato"
            description="Canais usados em propostas, pedidos e comunicações."
          >
            <Field id="customer-contact" label="Pessoa de contato">
              <Input
                id="customer-contact"
                name="contactName"
                defaultValue={customer?.contactName ?? ''}
              />
            </Field>
            <Field id="customer-email" label="E-mail" error={fieldErrors.email}>
              <Input
                id="customer-email"
                name="email"
                type="email"
                autoComplete="email"
                defaultValue={customer?.email ?? ''}
              />
            </Field>
            <Field id="customer-phone" label="Telefone">
              <Input
                id="customer-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                defaultValue={maskPhone(customer?.phone ?? '')}
                onChange={(event) => {
                  event.currentTarget.value = maskPhone(event.currentTarget.value);
                }}
              />
            </Field>
            <Field id="customer-mobile" label="Celular">
              <Input
                id="customer-mobile"
                name="mobile"
                type="tel"
                defaultValue={maskPhone(customer?.mobile ?? '')}
                onChange={(event) => {
                  event.currentTarget.value = maskPhone(event.currentTarget.value);
                }}
              />
            </Field>
            <Field id="customer-birth-date" label="Data de nascimento">
              <Input
                id="customer-birth-date"
                name="birthDate"
                type="date"
                defaultValue={customer?.birthDate?.slice(0, 10) ?? ''}
              />
            </Field>
          </FormSection>

          <FormSection id="endereco" title="Endereço">
            <Field id="customer-zip" label="CEP">
              <Input
                id="customer-zip"
                name="zipCode"
                inputMode="numeric"
                autoComplete="postal-code"
                defaultValue={maskZipCode(customer?.zipCode ?? '')}
                onChange={(event) => {
                  event.currentTarget.value = maskZipCode(event.currentTarget.value);
                }}
              />
            </Field>
            <Field id="customer-street" label="Logradouro">
              <Input
                id="customer-street"
                name="street"
                autoComplete="street-address"
                defaultValue={customer?.street ?? ''}
              />
            </Field>
            <Field id="customer-number" label="Número">
              <Input id="customer-number" name="number" defaultValue={customer?.number ?? ''} />
            </Field>
            <Field id="customer-complement" label="Complemento">
              <Input
                id="customer-complement"
                name="complement"
                defaultValue={customer?.complement ?? ''}
              />
            </Field>
            <Field id="customer-district" label="Bairro">
              <Input
                id="customer-district"
                name="district"
                defaultValue={customer?.district ?? ''}
              />
            </Field>
            <Field id="customer-city" label="Cidade">
              <Input
                id="customer-city"
                name="city"
                autoComplete="address-level2"
                defaultValue={customer?.city ?? ''}
              />
            </Field>
            <Field id="customer-state" label="UF">
              <Input
                id="customer-state"
                name="state"
                maxLength={2}
                autoComplete="address-level1"
                defaultValue={customer?.state ?? ''}
              />
            </Field>
            <Field id="customer-country" label="País">
              <Input
                id="customer-country"
                name="country"
                autoComplete="country-name"
                defaultValue={customer?.country ?? 'Brasil'}
              />
            </Field>
          </FormSection>

          <FormSection
            id="comercial"
            title="Comercial e fiscal"
            description="Condições comerciais e informações tributárias declaradas."
          >
            <Field id="customer-taxpayer" label="Tipo de contribuinte">
              <Select
                id="customer-taxpayer"
                name="taxPayerType"
                defaultValue={customer?.taxPayerType ?? ''}
              >
                <option value="">Não informado</option>
                <option value="CONTRIBUTOR">Contribuinte</option>
                <option value="EXEMPT">Isento</option>
                <option value="NON_CONTRIBUTOR">Não contribuinte</option>
              </Select>
            </Field>
            <Field id="customer-state-registration" label="Inscrição estadual">
              <Input
                id="customer-state-registration"
                name="stateRegistration"
                defaultValue={customer?.stateRegistration ?? ''}
              />
            </Field>
            <Field id="customer-municipal-registration" label="Inscrição municipal">
              <Input
                id="customer-municipal-registration"
                name="municipalRegistration"
                defaultValue={customer?.municipalRegistration ?? ''}
              />
            </Field>
            <Field id="customer-credit" label="Limite de crédito">
              <Input
                id="customer-credit"
                name="creditLimit"
                inputMode="decimal"
                defaultValue={
                  customer?.creditLimit != null ? formatCurrency(customer.creditLimit) : ''
                }
                onChange={(event) => {
                  event.currentTarget.value = maskCurrency(event.currentTarget.value);
                }}
              />
            </Field>
            <Field id="customer-terms" label="Prazo de pagamento (dias)">
              <Input
                id="customer-terms"
                name="paymentTermsDays"
                type="number"
                min="0"
                step="1"
                defaultValue={customer?.paymentTermsDays ?? ''}
              />
            </Field>
            <Field id="customer-price-list" label="Lista de preço">
              <Select
                id="customer-price-list"
                name="priceListId"
                defaultValue={customer?.priceListId ?? ''}
              >
                <option value="">Preço padrão do produto</option>
                {(priceLists ?? []).map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                    {list.isDefault ? ' (padrão da organização)' : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </FormSection>

          <FormSection id="observacoes" title="Observações">
            <div className="sm:col-span-2">
              <Field
                id="customer-notes"
                label="Notas internas"
                hint="Não inclua dados sensíveis desnecessários."
              >
                <Textarea
                  id="customer-notes"
                  name="notes"
                  className="min-h-32"
                  defaultValue={customer?.notes ?? ''}
                />
              </Field>
            </div>
          </FormSection>
        </div>

        <div className="space-y-6">
          <FormAside title="Resumo do cadastro">
            <p>
              Somente nome, tipo e status são essenciais para iniciar. Complete os demais dados
              conforme a relação comercial.
            </p>
            <p>CPF/CNPJ, telefone, CEP e moeda são desformatados antes do envio.</p>
          </FormAside>
        </div>
      </div>

      <div className="sticky bottom-0 z-20 mt-6 border-t bg-background/95 py-3 backdrop-blur">
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" asChild>
            <Link href={customer ? `/clientes/${customer.id}` : '/clientes'}>Cancelar</Link>
          </Button>
          <Button type="submit" disabled={submitting}>
            <Save className="size-4" />
            {submitting ? 'Salvando...' : customer ? 'Salvar alterações' : 'Cadastrar cliente'}
          </Button>
        </div>
      </div>
    </form>
  );
}
