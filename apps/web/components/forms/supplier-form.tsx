'use client';

import { IconDeviceFloppy } from '@tabler/icons-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { FormActions, FormAside, FormSection, SectionIndex } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { InlineAlert } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/fields';
import { omitLockedFields, usePermission } from '@/lib/access';
import { apiFetch } from '@/lib/api';
import { maskDocument, maskPhone, maskZipCode, optionalText, unmask } from '@/lib/form-utils';
import type { SupplierPayload, SupplierView } from '@/lib/types';

const sections = [
  { id: 'identificacao', label: 'Identificação' },
  { id: 'contato', label: 'Contato' },
  { id: 'endereco', label: 'Endereço' },
  { id: 'fiscal', label: 'Fiscal' },
  { id: 'observacoes', label: 'Observações' },
];

export function SupplierForm({ supplier }: { supplier?: SupplierView }): React.ReactNode {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const fiscal = usePermission('suppliers.privileged_fields');
  const fiscalLocked = fiscal.ready && !fiscal.allowed;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const email = optionalText(form.get('email'));
    const document = unmask(form.get('document'));
    const state = optionalText(form.get('state'))?.toUpperCase();
    const nextErrors: Record<string, string> = {};

    if (name.length < 2) nextErrors.name = 'Informe ao menos 2 caracteres.';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      nextErrors.email = 'Informe um e-mail válido.';
    }
    if (document && ![11, 14].includes(document.length)) {
      nextErrors.document = 'Informe um CPF com 11 ou CNPJ com 14 dígitos.';
    }
    if (state && state.length !== 2) nextErrors.state = 'Informe a UF com 2 letras.';
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      setError('Revise os campos destacados antes de salvar.');
      return;
    }

    const input: SupplierPayload = {
      code: optionalText(form.get('code')),
      kind: String(form.get('kind') ?? 'COMPANY') as SupplierPayload['kind'],
      name,
      tradeName: optionalText(form.get('tradeName')),
      document,
      stateRegistration: optionalText(form.get('stateRegistration')),
      municipalRegistration: optionalText(form.get('municipalRegistration')),
      taxPayerType: String(
        form.get('taxPayerType') ?? 'NON_CONTRIBUTOR',
      ) as SupplierPayload['taxPayerType'],
      contactName: optionalText(form.get('contactName')),
      email,
      phone: unmask(form.get('phone')),
      mobile: unmask(form.get('mobile')),
      zipCode: unmask(form.get('zipCode')),
      street: optionalText(form.get('street')),
      number: optionalText(form.get('number')),
      complement: optionalText(form.get('complement')),
      district: optionalText(form.get('district')),
      city: optionalText(form.get('city')),
      state,
      country: optionalText(form.get('country')),
      notes: optionalText(form.get('notes')),
      status: String(form.get('status') ?? 'ACTIVE') as SupplierPayload['status'],
    };
    const payload = omitLockedFields(input, fiscalLocked, [
      'code',
      'document',
      'stateRegistration',
      'municipalRegistration',
      'taxPayerType',
      'status',
    ]);

    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await apiFetch<{ id?: string }>(
        supplier ? `suppliers/${encodeURIComponent(supplier.id)}` : 'suppliers',
        {
          method: supplier ? 'PATCH' : 'POST',
          body: JSON.stringify(payload),
        },
      );
      const id = supplier?.id ?? result?.id;
      router.push(id ? `/fornecedores/${encodeURIComponent(id)}` : '/fornecedores');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Não foi possível salvar o fornecedor.');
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
            description="É este nome que a compra mostra. Só quem está ativo entra no pedido de compra."
          >
            <div className="sm:col-span-2">
              <Field
                id="supplier-name"
                label="Nome ou razão social"
                required
                error={fieldErrors.name}
                hint="Como a equipe encontra este fornecedor na compra."
              >
                <Input
                  id="supplier-name"
                  name="name"
                  defaultValue={supplier?.name ?? ''}
                  autoComplete="organization"
                  placeholder="Ex.: Distribuidora Norte Ltda"
                  aria-invalid={Boolean(fieldErrors.name)}
                  required
                />
              </Field>
            </div>
            <Field id="supplier-kind" label="Tipo" required>
              <Select id="supplier-kind" name="kind" defaultValue={supplier?.kind ?? 'COMPANY'}>
                <option value="PERSON">Pessoa física</option>
                <option value="COMPANY">Pessoa jurídica</option>
              </Select>
            </Field>
            <Field
              id="supplier-status"
              label="Situação"
              required
              hint="Inativo e bloqueado não aparecem na compra nova."
            >
              <Select
                id="supplier-status"
                name="status"
                defaultValue={supplier?.status ?? 'ACTIVE'}
                disabled={fiscalLocked}
              >
                <option value="ACTIVE">Pode fornecer</option>
                <option value="INACTIVE">Inativo</option>
                <option value="BLOCKED">Bloqueado</option>
              </Select>
            </Field>
            <Field id="supplier-trade-name" label="Nome fantasia">
              <Input
                id="supplier-trade-name"
                name="tradeName"
                defaultValue={supplier?.tradeName ?? ''}
              />
            </Field>
            <Field
              id="supplier-code"
              label="Código"
              hint="Use o código interno da sua operação, se houver."
            >
              <Input id="supplier-code" name="code" defaultValue={supplier?.code ?? ''} disabled={fiscalLocked} />
            </Field>
            <Field id="supplier-document" label="CPF ou CNPJ" error={fieldErrors.document} hint="Pode digitar com pontos. O sistema guarda só os números.">
              <Input
                id="supplier-document"
                name="document"
                disabled={fiscalLocked}
                inputMode="numeric"
                defaultValue={maskDocument(supplier?.document ?? '')}
                aria-invalid={Boolean(fieldErrors.document)}
                onChange={(event) => {
                  event.currentTarget.value = maskDocument(event.currentTarget.value);
                }}
              />
            </Field>
          </FormSection>

          <FormSection
            id="contato"
            title="Contato"
            description="Opcional. Serve para falar com quem emite a nota de compra."
          >
            <Field id="supplier-contact" label="Pessoa de contato">
              <Input
                id="supplier-contact"
                name="contactName"
                defaultValue={supplier?.contactName ?? ''}
              />
            </Field>
            <Field id="supplier-email" label="E-mail" error={fieldErrors.email}>
              <Input
                id="supplier-email"
                name="email"
                type="email"
                autoComplete="email"
                defaultValue={supplier?.email ?? ''}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </Field>
            <Field id="supplier-phone" label="Telefone">
              <Input
                id="supplier-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                defaultValue={maskPhone(supplier?.phone ?? '')}
                onChange={(event) => {
                  event.currentTarget.value = maskPhone(event.currentTarget.value);
                }}
              />
            </Field>
            <Field id="supplier-mobile" label="Celular">
              <Input
                id="supplier-mobile"
                name="mobile"
                type="tel"
                defaultValue={maskPhone(supplier?.mobile ?? '')}
                onChange={(event) => {
                  event.currentTarget.value = maskPhone(event.currentTarget.value);
                }}
              />
            </Field>
          </FormSection>

          <FormSection id="endereco" title="Endereço" description="Opcional. A nota de compra usa este endereço quando ele existir.">
            <Field id="supplier-zip" label="CEP">
              <Input
                id="supplier-zip"
                name="zipCode"
                inputMode="numeric"
                autoComplete="postal-code"
                defaultValue={maskZipCode(supplier?.zipCode ?? '')}
                onChange={(event) => {
                  event.currentTarget.value = maskZipCode(event.currentTarget.value);
                }}
              />
            </Field>
            <Field id="supplier-street" label="Logradouro">
              <Input
                id="supplier-street"
                name="street"
                autoComplete="street-address"
                defaultValue={supplier?.street ?? ''}
              />
            </Field>
            <Field id="supplier-number" label="Número">
              <Input id="supplier-number" name="number" defaultValue={supplier?.number ?? ''} />
            </Field>
            <Field id="supplier-complement" label="Complemento">
              <Input
                id="supplier-complement"
                name="complement"
                defaultValue={supplier?.complement ?? ''}
              />
            </Field>
            <Field id="supplier-district" label="Bairro">
              <Input
                id="supplier-district"
                name="district"
                defaultValue={supplier?.district ?? ''}
              />
            </Field>
            <Field id="supplier-city" label="Cidade">
              <Input
                id="supplier-city"
                name="city"
                autoComplete="address-level2"
                defaultValue={supplier?.city ?? ''}
              />
            </Field>
            <Field id="supplier-state" label="UF" error={fieldErrors.state}>
              <Input
                id="supplier-state"
                name="state"
                maxLength={2}
                autoComplete="address-level1"
                defaultValue={supplier?.state ?? ''}
                aria-invalid={Boolean(fieldErrors.state)}
              />
            </Field>
            <Field id="supplier-country" label="País">
              <Input
                id="supplier-country"
                name="country"
                autoComplete="country-name"
                defaultValue={supplier?.country ?? 'Brasil'}
              />
            </Field>
          </FormSection>

          <FormSection
            id="fiscal"
            title="Fiscal"
            description={
              fiscalLocked
                ? 'Sua função não altera documento, inscrições nem situação.'
                : 'Guarde o enquadramento do fornecedor. Esta tela não envia nota para a SEFAZ.'
            }
            disabled={fiscalLocked}
          >
            <Field id="supplier-taxpayer" label="Tipo de contribuinte" required>
              <Select
                id="supplier-taxpayer"
                name="taxPayerType"
                defaultValue={supplier?.taxPayerType ?? 'NON_CONTRIBUTOR'}
              >
                <option value="CONTRIBUTOR">Contribuinte</option>
                <option value="EXEMPT">Isento</option>
                <option value="NON_CONTRIBUTOR">Não contribuinte</option>
              </Select>
            </Field>
            <Field id="supplier-state-registration" label="Inscrição estadual">
              <Input
                id="supplier-state-registration"
                name="stateRegistration"
                defaultValue={supplier?.stateRegistration ?? ''}
              />
            </Field>
            <Field id="supplier-municipal-registration" label="Inscrição municipal">
              <Input
                id="supplier-municipal-registration"
                name="municipalRegistration"
                defaultValue={supplier?.municipalRegistration ?? ''}
              />
            </Field>
          </FormSection>

          <FormSection id="observacoes" title="Observações">
            <div className="sm:col-span-2">
              <Field
                id="supplier-notes"
                label="Notas internas"
                hint="Não inclua dados sensíveis desnecessários."
              >
                <Textarea
                  id="supplier-notes"
                  name="notes"
                  className="min-h-32"
                  defaultValue={supplier?.notes ?? ''}
                />
              </Field>
            </div>
          </FormSection>
        </div>

        <FormAside title="Resumo do cadastro">
          <p>Para comprar, basta o nome e a situação Pode fornecer.</p>
          <p>Quando a compra for recebida, o custo do produto passa a ser o desta nota.</p>
        </FormAside>
      </div>

      <FormActions>
        <Button variant="secondary" asChild>
          <Link href={supplier ? `/fornecedores/${supplier.id}` : '/fornecedores'}>Cancelar</Link>
        </Button>
        <Button type="submit" disabled={submitting}>
          <IconDeviceFloppy className="size-4" />
          {submitting ? 'Salvando...' : supplier ? 'Salvar alterações' : 'Cadastrar fornecedor'}
        </Button>
      </FormActions>
    </form>
  );
}
