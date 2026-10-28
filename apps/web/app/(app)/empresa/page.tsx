'use client';

import { useCallback, useEffect, useState } from 'react';

import { DocumentLookup, ZipLookup } from '@/components/forms/registry-lookup';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, FieldHelp, Input, Select } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { loadOrganization, organizationResource } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

type StoredCertificate = {
  branchId: string;
  subject: string;
  notAfter: string;
};

export default function CompanyPage(): React.ReactNode {
  const loader = useCallback(() => loadOrganization(), []);
  const companyWrite = usePermission('organization.write');
  const companyLocked = companyWrite.ready && !companyWrite.allowed;
  const { data, error, loading, reload } = useResource(loader, organizationResource);
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [certificate, setCertificate] = useState<StoredCertificate | null>(null);
  const [certificateNote, setCertificateNote] = useState<string | null>(null);
  const organization = data?.organization;
  const branch = data?.branches[0];

  useEffect(() => {
    if (!data || companyLocked) return;
    let active = true;
    void apiFetch<StoredCertificate[]>('fiscal/certificates')
      .then((rows) => {
        if (active) setCertificate(rows.find((row) => row.branchId === branch?.id) ?? rows[0] ?? null);
      })
      .catch(() => {
        if (active) setCertificate(null);
      });
    return () => {
      active = false;
    };
  }, [data, companyLocked, branch?.id, saved]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (companyLocked) {
      setFailure('Sua função não altera os dados da empresa.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const state = String(form.get('state') ?? '').trim().toUpperCase();
    const cityCode = String(form.get('cityCode') ?? '').replace(/\D/g, '');
    setFailure(null);
    setSaved(false);
    try {
      await apiFetch('organization', {
        method: 'PATCH',
        body: JSON.stringify({
          document: String(form.get('document') ?? ''),
          stateRegistration: String(form.get('stateRegistration') ?? ''),
          taxRegime: String(form.get('taxRegime') ?? '') || null,
          ibsCbsEmission: form.get('ibsCbsEmission') === 'on',
          zipCode: String(form.get('zipCode') ?? ''),
          street: String(form.get('street') ?? ''),
          number: String(form.get('number') ?? ''),
          district: String(form.get('district') ?? ''),
          city: String(form.get('city') ?? ''),
          cityCode: cityCode.length === 7 ? cityCode : null,
          state: state || null,
        }),
      });
      if (branch) {
        await apiFetch(`branches/${branch.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            city: String(form.get('city') ?? ''),
            cityCode: cityCode.length === 7 ? cityCode : null,
            state: state || null,
            street: String(form.get('street') ?? ''),
            number: String(form.get('number') ?? ''),
            district: String(form.get('district') ?? ''),
            zipCode: String(form.get('zipCode') ?? ''),
            fiscalEnvironment: String(form.get('fiscalEnvironment') ?? 'HOMOLOGATION'),
            crt: String(form.get('crt') ?? '') || null,
            nfceSeries: String(form.get('nfceSeries') ?? '1'),
            nfeSeries: String(form.get('nfeSeries') ?? '1'),
            nfceCscId: String(form.get('nfceCscId') ?? ''),
            nfceCscToken: String(form.get('nfceCscToken') ?? ''),
          }),
        });
      }
      setSaved(true);
      await reload();
    } catch (saveError) {
      setFailure(saveError instanceof ApiError ? saveError.message : 'Não foi possível salvar.');
    }
  }

  async function uploadCertificate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branch) return;
    const form = new FormData(event.currentTarget);
    const file = form.get('pfx');
    const password = String(form.get('password') ?? '');
    if (!(file instanceof File) || file.size === 0) {
      setCertificateNote('Escolha o arquivo .pfx do certificado A1.');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    setCertificateNote(null);
    setFailure(null);
    try {
      const savedCertificate = await apiFetch<StoredCertificate>('fiscal/certificates', {
        method: 'POST',
        body: JSON.stringify({
          branchId: branch.id,
          pfxBase64: btoa(binary),
          password,
        }),
      });
      setCertificate(savedCertificate);
      setCertificateNote(`Certificado gravado: ${savedCertificate.subject}`);
      event.currentTarget.reset();
    } catch (uploadError) {
      setFailure(uploadError instanceof ApiError ? uploadError.message : 'Não foi possível gravar o certificado.');
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Empresa"
        description="Dados do emitente, código do município e certificado A1. CFOP e CST continuam no produto."
      />
      {loading ? <LoadingState label="Carregando empresa..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">Dados salvos.</InlineAlert> : null}
      {data ? (
        <>
          <form className="space-y-4" onSubmit={(event) => void save(event)}>
            <fieldset disabled={companyLocked} className="m-0 grid min-w-0 gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2">
              <Field
                id="company-document"
                label="CNPJ"
                info="Número da empresa na Receita, com 14 dígitos. É quem emite a nota. Digite e use Consultar para trazer o endereço. Tem de ser o mesmo CNPJ do certificado A1."
              >
                <DocumentLookup id="company-document" defaultValue={organization?.document ?? ''} disabled={companyLocked} />
              </Field>
              <Field
                id="company-ie"
                label="Inscrição estadual"
                info="Número do cadastro de ICMS desta empresa na SEFAZ do estado. Copie do comprovante da inscrição. Sem ele a nota real é recusada."
              >
                <Input id="company-ie" name="stateRegistration" defaultValue={organization?.stateRegistration ?? ''} />
              </Field>
              <Field
                id="company-regime"
                label="Regime"
                info="Forma como a empresa recolhe imposto: Simples Nacional, lucro presumido ou lucro real. O contador informa. Se o CRT ficar vazio, Simples vira 1 e lucro presumido ou real vira 3."
              >
                <Select id="company-regime" name="taxRegime" defaultValue={organization?.taxRegime ?? ''}>
                  <option value="">Selecione</option>
                  <option value="SIMPLES_NACIONAL">Simples Nacional</option>
                  <option value="LUCRO_PRESUMIDO">Lucro presumido</option>
                  <option value="LUCRO_REAL">Lucro real</option>
                </Select>
              </Field>
              <Field
                id="company-ibs-cbs"
                label="IBS e CBS na nota"
                info="Desligado, a nota continua só com ICMS, PIS e COFINS. Ligado, a emissão passa a exigir o CST 000 e o cClassTrib de cada item e envia o grupo IBS/CBS. Em 2026 a lei fixa 0,1% de IBS da UF, 0% do município e 0,9% de CBS, por fora do total. O código vem do contador: o Kommex não traz a tabela nacional. O Imposto Seletivo não entra neste envio."
              >
                <label className="flex min-h-11 items-center gap-2 text-sm" htmlFor="company-ibs-cbs-flag">
                  <input
                    id="company-ibs-cbs-flag"
                    name="ibsCbsEmission"
                    type="checkbox"
                    defaultChecked={organization?.ibsCbsEmission === true}
                  />
                  Enviar IBS e CBS na nota real
                </label>
              </Field>
              <Field
                id="company-crt"
                label="CRT"
                info="Código de regime tributário que vai na nota. 1 Simples, 2 Simples acima do sublimite, 3 regime normal, 4 MEI. Deixe Pelo regime quando o campo de cima já estiver certo."
              >
                <Select id="company-crt" name="crt" defaultValue={branch?.crt ?? ''}>
                  <option value="">Pelo regime</option>
                  <option value="1">1 — Simples Nacional</option>
                  <option value="2">2 — Simples, excesso de sublimite</option>
                  <option value="3">3 — Regime normal</option>
                  <option value="4">4 — MEI</option>
                </Select>
              </Field>
              <Field
                id="company-zip"
                label="CEP"
                info="Oito dígitos do endereço da empresa. Ao completar, a consulta preenche rua, bairro, cidade, UF e o código IBGE. Confira antes de salvar."
              >
                <ZipLookup id="company-zip" defaultValue={organization?.zipCode ?? ''} disabled={companyLocked} />
              </Field>
              <Field
                id="company-street"
                label="Logradouro"
                info="Rua, avenida ou rodovia do emitente, sem o número. A consulta de CEP preenche quando o Correio tem o logradouro."
              >
                <Input id="company-street" name="street" defaultValue={organization?.street ?? ''} />
              </Field>
              <Field
                id="company-number"
                label="Número"
                info="Número do imóvel no endereço do emitente. Se não houver número, preencha S/N."
              >
                <Input id="company-number" name="number" defaultValue={organization?.number ?? ''} />
              </Field>
              <Field
                id="company-district"
                label="Bairro"
                info="Bairro do endereço do emitente. A consulta de CEP preenche. A nota exige este campo."
              >
                <Input id="company-district" name="district" defaultValue={organization?.district ?? ''} />
              </Field>
              <Field
                id="company-city"
                label="Cidade"
                info="Nome do município do emitente. A consulta de CEP preenche. Tem de ser o município da inscrição estadual."
              >
                <Input id="company-city" name="city" defaultValue={organization?.city ?? ''} />
              </Field>
              <Field
                id="company-city-code"
                label="Código IBGE"
                info="Sete dígitos do município na tabela do IBGE. A nota recusa a cidade sem ele. A consulta de CEP preenche. Os dois primeiros dígitos precisam bater com a UF."
              >
                <Input id="company-city-code" name="cityCode" inputMode="numeric" maxLength={7} defaultValue={organization?.cityCode ?? ''} />
              </Field>
              <Field
                id="company-state"
                label="UF"
                info="Sigla do estado, com duas letras, a mesma da inscrição estadual. Exemplo: SP."
              >
                <Input id="company-state" name="state" maxLength={2} defaultValue={organization?.state ?? ''} />
              </Field>
              <Field
                id="company-env"
                label="Ambiente fiscal"
                info="Homologação manda a nota de teste para a SEFAZ, sem valor fiscal. Produção emite a nota de verdade. Mude para produção só depois do credenciamento no estado e do certificado A1."
              >
                <Select
                  id="company-env"
                  name="fiscalEnvironment"
                  defaultValue={branch?.fiscalEnvironment ?? 'HOMOLOGATION'}
                >
                  <option value="HOMOLOGATION">Homologação</option>
                  <option value="PRODUCTION">Produção</option>
                </Select>
              </Field>
              <Field
                id="company-nfce"
                label="Série NFC-e"
                info="Série do cupom, modelo 65. Use 1 se esta empresa ainda não emitiu NFC-e. Se o contador já usa outra série neste CNPJ, coloque essa série."
              >
                <Input id="company-nfce" name="nfceSeries" defaultValue={branch?.nfceSeries ?? '1'} />
              </Field>
              <Field
                id="company-nfe"
                label="Série NF-e"
                info="Série da nota modelo 55. Use 1 se esta empresa ainda não emitiu NF-e. Se já existe série autorizada para este CNPJ, use a mesma."
              >
                <Input id="company-nfe" name="nfeSeries" defaultValue={branch?.nfeSeries ?? '1'} />
              </Field>
              <Field
                id="company-csc-id"
                label="ID do CSC"
                info="Número de identificação do código de segurança da NFC-e, entregue pela SEFAZ. Não é o token. Homologação e produção têm identificadores diferentes."
              >
                <Input id="company-csc-id" name="nfceCscId" defaultValue={branch?.nfceCscId ?? ''} />
              </Field>
              <Field
                id="company-csc"
                label="Token CSC"
                info="Código secreto da NFC-e, também entregue pela SEFAZ. Use o token de homologação enquanto o ambiente for homologação. Sem o par ID e token, o cupom real não sai."
              >
                <Input id="company-csc" name="nfceCscToken" defaultValue={branch?.nfceCscToken ?? ''} autoComplete="off" />
              </Field>
            </fieldset>
            {companyLocked ? (
              <p className="text-sm text-muted">Sua função não altera os dados da empresa.</p>
            ) : (
              <Button type="submit">Salvar</Button>
            )}
          </form>
          {companyLocked || !branch ? null : (
            <form className="grid gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2" onSubmit={(event) => void uploadCertificate(event)}>
              <div className="sm:col-span-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  Certificado digital A1
                  <FieldHelp label="Certificado digital A1">
                    Arquivo do certificado da empresa, tipo A1, no formato .pfx ou .p12, com o mesmo CNPJ do emitente. A senha é a que abre esse arquivo. Os dois ficam gravados cifrados. Sem o certificado, a emissão continua no teste SANDBOX.
                  </FieldHelp>
                </p>
                <p className="mt-1 text-sm text-muted">
                  {certificate
                    ? `${certificate.subject}. Válido até ${new Date(certificate.notAfter).toLocaleDateString('pt-BR')}.`
                    : 'Nenhum certificado nesta filial. Sem ele, a emissão continua no teste SANDBOX.'}
                </p>
                {certificateNote ? <p className="mt-1 text-sm text-muted">{certificateNote}</p> : null}
              </div>
              <Field
                id="company-pfx"
                label="Arquivo .pfx"
                info="Arquivo do certificado A1 que a certificadora entregou, extensão .pfx ou .p12. Escolha o arquivo desta empresa, não o de outra."
              >
                <input
                  id="company-pfx"
                  name="pfx"
                  type="file"
                  accept=".pfx,.p12"
                  className="min-h-11 w-full text-sm text-foreground file:mr-3 file:rounded-xl file:border-0 file:bg-surface-subtle file:px-3 file:py-2"
                />
              </Field>
              <Field
                id="company-pfx-password"
                label="Senha do certificado"
                info="Senha definida quando o certificado A1 foi emitido. Ela só serve para abrir o arquivo. Depois de gravar, a senha não volta para a tela."
              >
                <Input id="company-pfx-password" name="password" type="password" autoComplete="new-password" />
              </Field>
              <div className="sm:col-span-2">
                <Button type="submit" variant="secondary">Gravar certificado</Button>
              </div>
            </form>
          )}
        </>
      ) : null}
    </div>
  );
}
