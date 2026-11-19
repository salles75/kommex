'use client';

import { IconDeviceFloppy } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';

import { FormActions, FormAside, FormSection, SectionIndex } from '@/components/forms/form-layout';
import { DocumentLookup, ZipLookup } from '@/components/forms/registry-lookup';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { DateInput } from '@/components/ui/date-input';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { omitLockedFields, usePermission } from '@/lib/access';
import { apiFetch } from '@/lib/api';
import {
  maskCurrency,
  maskPhone,
  optionalNumber,
  optionalText,
  parseCurrency,
  type CustomerPayload,
  unmask,
} from '@/lib/form-utils';
import { formatCurrency, readCalendarDate } from '@/lib/format';
import type { CustomerView } from '@/lib/types';
import { loadPriceLists, priceListResource } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';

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
  const commercial = usePermission('customers.privileged_fields');
  const commercialLocked = commercial.ready && !commercial.allowed;
  const listsLoader = useCallback(() => loadPriceLists(), []);
  const { data: priceLists } = useResource(listsLoader, priceListResource);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const nextErrors: Record<string, string> = {};
    const name = String(form.get('name') ?? '').trim();
    const email = optionalText(form.get('email'));
    const price = parseCurrency(String(form.get('creditLimit') ?? ''));
    if (name.length < 2) nextErrors.name = 'Informe ao menos 2 caracteres.';
    const birth = readCalendarDate(form, 'birthDate');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      nextErrors.email = 'Informe um e-mail válido.';
    }
    if (birth.error) nextErrors.birthDate = birth.error;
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
      birthDate: birth.value,
      zipCode: unmask(form.get('zipCode')),
      street: optionalText(form.get('street')),
      number: optionalText(form.get('number')),
      complement: optionalText(form.get('complement')),
      district: optionalText(form.get('district')),
      city: optionalText(form.get('city')),
      cityCode: (() => {
        const code = String(form.get('cityCode') ?? '').replace(/\D/g, '');
        return code.length === 7 ? code : null;
      })(),
      state: optionalText(form.get('state'))?.toUpperCase(),
      country: optionalText(form.get('country')),
      creditLimit: price,
      paymentTermsDays: optionalNumber(form.get('paymentTermsDays')),
      priceListId: optionalText(form.get('priceListId')) ?? (customer ? null : undefined),
      notes: optionalText(form.get('notes')),
      status,
    };
    const payload = omitLockedFields(input, commercialLocked, [
      'code',
      'document',
      'stateRegistration',
      'municipalRegistration',
      'taxPayerType',
      'creditLimit',
      'paymentTermsDays',
      'priceListId',
      'status',
    ]);

    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await apiFetch<{ id?: string }>(
        customer ? `customers/${encodeURIComponent(customer.id)}` : 'customers',
        {
          method: customer ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        },
      );
      const id = customer?.id ?? result?.id;
      router.push(id ? `/clientes/${encodeURIComponent(id)}` : '/clientes');
      router.refresh();
    } catch (caught) {
      setError(describeFailure(caught, 'Não foi possível salvar o cliente.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="pb-20">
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
            description="É este nome que o pedido, o caixa e as contas a receber mostram."
          >
            <div className="sm:col-span-2">
              <Field
                id="customer-name"
                label="Nome ou razão social"
                required
                error={fieldErrors.name}
                hint="Como a equipe encontra este cliente na venda."
              >
                <Input
                  id="customer-name"
                  name="name"
                  defaultValue={customer?.name}
                  autoComplete="name"
                  placeholder="Ex.: Maria Souza ou Mercado Silva Ltda"
                  required
                />
              </Field>
            </div>
            <Field id="customer-kind" label="Tipo" required hint="Pessoa física pede CPF. Empresa pede CNPJ.">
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
            <Field
              id="customer-status"
              label="Situação"
              required
              hint="Inativo e bloqueado não aparecem no pedido novo."
            >
              <Select
                id="customer-status"
                name="status"
                defaultValue={customer?.status ?? 'ACTIVE'}
                required
                disabled={commercialLocked}
              >
                <option value="ACTIVE">Pode comprar</option>
                <option value="INACTIVE">Inativo</option>
                <option value="BLOCKED">Bloqueado</option>
              </Select>
            </Field>
            <Field id="customer-trade-name" label="Nome fantasia" hint="Opcional. Útil quando a empresa é conhecida por outro nome.">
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
              <Input id="customer-code" name="code" defaultValue={customer?.code ?? ''} disabled={commercialLocked} />
            </Field>
            <Field
              id="customer-document"
              label="CPF ou CNPJ"
              hint="Pode digitar com pontos. O sistema guarda só os números."
            >
              <DocumentLookup
                id="customer-document"
                defaultValue={customer?.document ?? ''}
                disabled={commercialLocked}
              />
            </Field>
          </FormSection>

          <FormSection
            id="contato"
            title="Contato"
            description="Opcional. Serve para achar a pessoa certa quando o pedido precisar de retorno."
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
            <Field id="customer-birth-date" label="Data de nascimento" error={fieldErrors.birthDate}>
              <DateInput
                id="customer-birth-date"
                name="birthDate"
                defaultValue={customer?.birthDate?.slice(0, 10) ?? ''}
              />
            </Field>
          </FormSection>

          <FormSection id="endereco" title="Endereço" description="Opcional. A entrega e a nota usam este endereço quando ele existir.">
            <Field id="customer-zip" label="CEP" hint="Com os 8 dígitos, o endereço é preenchido.">
              <ZipLookup id="customer-zip" defaultValue={customer?.zipCode ?? ''} />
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
              <input type="hidden" name="cityCode" defaultValue={customer?.cityCode ?? ''} />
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
            description={
              commercialLocked
                ? 'Sua função não altera limite, tabela, documento nem situação.'
                : 'O limite trava a venda a prazo. A lista daqui entra sozinha no pedido novo.'
            }
            disabled={commercialLocked}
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
            <Field id="customer-credit" label="Limite de crédito" hint="Acima disso, a venda a prazo não é criada.">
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
            <Field id="customer-terms" label="Prazo de pagamento (dias)" hint="Quantos dias o cliente tem para pagar a venda a prazo.">
              <Input
                id="customer-terms"
                name="paymentTermsDays"
                type="number"
                min="0"
                step="1"
                defaultValue={customer?.paymentTermsDays ?? ''}
              />
            </Field>
            <Field id="customer-price-list" label="Lista de preço" hint="O pedido novo escolhe esta lista ao selecionar o cliente.">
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

          <FormSection id="observacoes" title="Observações" description="Só a equipe vê.">
            <div className="sm:col-span-2">
              <Field
                id="customer-notes"
                label="Anotação interna"
                hint="Não coloque senha, cartão ou dado que não precise ficar aqui."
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
            <p>Para vender, basta o nome e a situação Pode comprar. O pedido novo só lista esses clientes.</p>
            <p>Documento, telefone e endereço podem ficar para depois. O pedido não espera esses campos.</p>
          </FormAside>
        </div>
      </div>

      <FormActions>
        <Button variant="secondary" asChild>
          <Link href={customer ? `/clientes/${customer.id}` : '/clientes'}>Cancelar</Link>
        </Button>
        <Button type="submit" disabled={submitting}>
          <IconDeviceFloppy className="size-4" />
          {submitting ? 'Salvando...' : customer ? 'Salvar alterações' : 'Cadastrar cliente'}
        </Button>
      </FormActions>
    </form>
  );
}
