'use client';

import { useCallback, useState } from 'react';

import { DocumentLookup, ZipLookup } from '@/components/forms/registry-lookup';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { loadOrganization, organizationResource, type OrganizationProfile } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

export default function CompanyPage(): React.ReactNode {
  const loader = useCallback(() => loadOrganization(), []);
  const companyWrite = usePermission('organization.write');
  const companyLocked = companyWrite.ready && !companyWrite.allowed;
  const { data, error, loading, reload } = useResource(loader, organizationResource);
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const organization = data?.organization;

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (companyLocked) {
      setFailure('Sua função não altera os dados da empresa.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const state = String(form.get('state') ?? '').trim().toUpperCase();
    setFailure(null);
    setSaved(false);
    try {
      await apiFetch('organization', {
        method: 'PATCH',
        body: JSON.stringify({
          document: String(form.get('document') ?? ''),
          stateRegistration: String(form.get('stateRegistration') ?? ''),
          taxRegime: String(form.get('taxRegime') ?? '') || null,
          zipCode: String(form.get('zipCode') ?? ''),
          street: String(form.get('street') ?? ''),
          number: String(form.get('number') ?? ''),
          district: String(form.get('district') ?? ''),
          city: String(form.get('city') ?? ''),
          state: state || null,
        }),
      });
      const branch = data?.branches[0];
      if (branch) {
        await apiFetch(`branches/${branch.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            city: String(form.get('city') ?? ''),
            state: state || null,
            street: String(form.get('street') ?? ''),
            number: String(form.get('number') ?? ''),
            district: String(form.get('district') ?? ''),
            zipCode: String(form.get('zipCode') ?? ''),
            fiscalEnvironment: String(form.get('fiscalEnvironment') ?? 'HOMOLOGATION'),
            nfceSeries: String(form.get('nfceSeries') ?? '1'),
            nfeSeries: String(form.get('nfeSeries') ?? '1'),
          }),
        });
      }
      setSaved(true);
      await reload();
    } catch (saveError) {
      setFailure(saveError instanceof ApiError ? saveError.message : 'Não foi possível salvar.');
    }
  }

  return (
    <form className="space-y-4" onSubmit={(event) => void save(event)}>
      <PageHeader
        title="Empresa"
        description="Dados do emitente. CFOP e CST continuam no produto, definidos com o contador."
      />
      {loading ? <LoadingState label="Carregando empresa..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">Dados salvos.</InlineAlert> : null}
      {data ? (
        <>
      <fieldset disabled={companyLocked} className="m-0 grid min-w-0 gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2">
        <Field id="company-document" label="CNPJ" hint="Consulte para preencher o endereço.">
          <DocumentLookup id="company-document" defaultValue={organization?.document ?? ''} disabled={companyLocked} />
        </Field>
        <Field id="company-ie" label="Inscrição estadual">
          <Input id="company-ie" name="stateRegistration" defaultValue={organization?.stateRegistration ?? ''} />
        </Field>
        <Field id="company-regime" label="Regime">
          <Select id="company-regime" name="taxRegime" defaultValue={organization?.taxRegime ?? ''}>
            <option value="">Selecione</option>
            <option value="SIMPLES_NACIONAL">Simples Nacional</option>
            <option value="LUCRO_PRESUMIDO">Lucro presumido</option>
            <option value="LUCRO_REAL">Lucro real</option>
          </Select>
        </Field>
        <Field id="company-zip" label="CEP" hint="Com os 8 dígitos, o endereço é preenchido.">
          <ZipLookup id="company-zip" defaultValue={organization?.zipCode ?? ''} disabled={companyLocked} />
        </Field>
        <Field id="company-street" label="Logradouro">
          <Input id="company-street" name="street" defaultValue={organization?.street ?? ''} />
        </Field>
        <Field id="company-number" label="Número">
          <Input id="company-number" name="number" defaultValue={organization?.number ?? ''} />
        </Field>
        <Field id="company-district" label="Bairro">
          <Input id="company-district" name="district" defaultValue={organization?.district ?? ''} />
        </Field>
        <Field id="company-city" label="Cidade">
          <Input id="company-city" name="city" defaultValue={organization?.city ?? ''} />
        </Field>
        <Field id="company-state" label="UF">
          <Input id="company-state" name="state" maxLength={2} defaultValue={organization?.state ?? ''} />
        </Field>
        <Field id="company-env" label="Ambiente fiscal">
          <Select
            id="company-env"
            name="fiscalEnvironment"
            defaultValue={data?.branches[0]?.fiscalEnvironment ?? 'HOMOLOGATION'}
          >
            <option value="HOMOLOGATION">Homologação</option>
            <option value="PRODUCTION">Produção</option>
          </Select>
        </Field>
        <Field id="company-nfce" label="Série NFC-e">
          <Input id="company-nfce" name="nfceSeries" defaultValue={data?.branches[0]?.nfceSeries ?? '1'} />
        </Field>
        <Field id="company-nfe" label="Série NF-e">
          <Input id="company-nfe" name="nfeSeries" defaultValue={data?.branches[0]?.nfeSeries ?? '1'} />
        </Field>
      </fieldset>
      {companyLocked ? (
        <p className="text-sm text-muted">Sua função não altera os dados da empresa.</p>
      ) : (
        <Button type="submit">Salvar</Button>
      )}
        </>
      ) : null}
    </form>
  );
}
