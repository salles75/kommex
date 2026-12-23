'use client';

import { IconBuilding, IconBuildingBank, IconDeviceDesktop, IconDeviceFloppy, IconKey, IconMapPin, IconShieldCheck } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';

import { DocumentLookup, ZipLookup } from '@/components/forms/registry-lookup';
import { FormActions, FormSection, SectionIndex } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, FieldHelp, Input, Select } from '@/components/ui/fields';
import { Badge, PageHeader } from '@/components/ui/page';
import { useAccess, usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { optionalNumber } from '@/lib/form-utils';
import { formatLocalDate } from '@/lib/format';
import { loadOrganization, organizationResource } from '@/lib/screen-data';
import { clearSessionCache, loadSession } from '@/lib/session';
import { useResource } from '@/lib/use-resource';
import { describeFailure } from '@/lib/failure';
import { syncLabel, useSyncStatus } from '@/lib/sync-status';

type StoredCertificate = {
  branchId: string;
  kind?: string;
  keyMode?: string;
  subject: string;
  notAfter: string;
};

export default function CompanyPage(): React.ReactNode {
  const loader = useCallback(() => loadOrganization(), []);
  const access = useAccess();
  const owner = access.user?.role === 'OWNER';
  const companyWrite = usePermission('organization.write');
  const companyLocked = companyWrite.ready && !companyWrite.allowed;
  const { data, error, loading, reload } = useResource(loader, organizationResource);
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [environment, setEnvironment] = useState('HOMOLOGATION');
  const [certificate, setCertificate] = useState<StoredCertificate | null>(null);
  const [certificateNote, setCertificateNote] = useState<string | null>(null);
  const [computerId, setComputerId] = useState<string | null>(null);
  const [computerName, setComputerName] = useState('');
  const syncStatus = useSyncStatus();
  const [marking, setMarking] = useState(false);
  const organization = data?.organization;
  const branch = data?.branches[0];
  const thisIsBase =
    Boolean(computerId) &&
    organization?.baseComputerId?.toLowerCase() === computerId?.toLowerCase();

  useEffect(() => {
    if (branch?.fiscalEnvironment) setEnvironment(branch.fiscalEnvironment);
  }, [branch?.fiscalEnvironment]);


  useEffect(() => {
    if (!owner) return;
    let active = true;
    void apiFetch<{ machineId: string; suggestedName: string }>('organization/this-computer')
      .then((computer) => {
        if (!active) return;
        setComputerId(computer.machineId);
        setComputerName((current) => (current.trim().length >= 2 ? current : computer.suggestedName.trim().slice(0, 40)));
      })
      .catch((caught: unknown) => {
        if (active) setFailure(describeFailure(caught, 'Não foi possível identificar este computador.'));
      });
    return () => {
      active = false;
    };
  }, [owner]);

  useEffect(() => {
    if (!thisIsBase || !organization?.baseComputerName) return;
    setComputerName(organization.baseComputerName);
  }, [thisIsBase, organization?.baseComputerName]);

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
    const name = String(form.get('name') ?? '').trim();
    const state = String(form.get('state') ?? '').trim().toUpperCase();
    const cityCode = String(form.get('cityCode') ?? '').replace(/\D/g, '');
    if (name.length < 2) {
      setFailure('Informe o nome da empresa.');
      return;
    }
    setFailure(null);
    setSaved(false);
    setSaving(true);
    try {
      await apiFetch('organization', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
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
          pixKey: String(form.get('pixKey') ?? ''),
          pixKeyType: String(form.get('pixKeyType') ?? '') || null,
          bankName: String(form.get('bankName') ?? ''),
          bankAgency: String(form.get('bankAgency') ?? ''),
          bankAccount: String(form.get('bankAccount') ?? ''),
          bankAccountDigit: String(form.get('bankAccountDigit') ?? ''),
          bankAccountType: String(form.get('bankAccountType') ?? '') || null,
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
            fiscalEnvironment: environment,
            crt: String(form.get('crt') ?? '') || null,
            nfceSeries: String(form.get('nfceSeries') ?? '100'),
            nfeSeries: String(form.get('nfeSeries') ?? '1'),
            nfceMaxAmount: optionalNumber(form.get('nfceMaxAmount')) ?? 10000,
            nfceContingencyMaxAmount: optionalNumber(form.get('nfceContingencyMaxAmount')) ?? 200000,
            nfceCscId: String(form.get('nfceCscId') ?? ''),
            nfceCscToken: String(form.get('nfceCscToken') ?? ''),
          }),
        });
      }
      setSaved(true);
      await reload();
      clearSessionCache();
      await loadSession({ fresh: true });
      window.dispatchEvent(new Event('kommex-session'));
    } catch (saveError) {
      setFailure(describeFailure(saveError, 'Não foi possível salvar.'));
    } finally {
      setSaving(false);
    }
  }

  async function markBaseComputer(clear: boolean) {
    if (!computerId) return;
    const name = computerName.trim();
    if (!clear && name.length < 2) {
      setFailure('Dê um nome curto a este computador.');
      return;
    }
    setFailure(null);
    setSaved(false);
    setMarking(true);
    try {
      await apiFetch('organization/base-computer', {
        method: 'POST',
        body: JSON.stringify(clear ? { clear: true } : { name }),
      });
      setSaved(true);
      await reload();
    } catch (markError) {
      setFailure(describeFailure(markError, 'Não foi possível registrar o computador principal.'));
    } finally {
      setMarking(false);
    }
  }

  async function uploadCertificate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!branch) return;
    const form = new FormData(event.currentTarget);
    const file = form.get('pfx');
    const password = String(form.get('password') ?? '');
    if (!(file instanceof File) || file.size === 0) {
      setCertificateNote('Escolha o arquivo do certificado: .pfx, .p12, .cer ou .crt.');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    setCertificateNote(null);
    setFailure(null);
    setUploading(true);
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
      setCertificateNote(certificateSummary(savedCertificate));
      event.currentTarget.reset();
    } catch (uploadError) {
      setFailure(describeFailure(uploadError, 'Não foi possível gravar o certificado.'));
    } finally {
      setUploading(false);
    }
  }

  const certificado = certificateStatus(certificate);

  return (
    <div className="space-y-4 pb-24">
      <PageHeader
        title="Empresa"
        description="Nome, emitente, endereço, PIX da empresa, parâmetros da SEFAZ e certificado. CFOP e CST continuam no produto."
      />
      {loading ? <LoadingState label="Carregando empresa..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">Dados salvos.</InlineAlert> : null}
      {data ? (
        <div className="grid gap-6 xl:grid-cols-[12rem_minmax(0,1fr)]">
          <SectionIndex
            items={[
              { id: 'sincronizacao', label: 'Nuvem', tone: syncStatus?.online ? 'ready' : 'needed' },
              ...(owner
                ? [
                    {
                      id: 'computador',
                      label: 'PC base',
                      tone: (organization?.baseComputerId ? 'ready' : 'needed') as 'ready' | 'needed',
                    },
                  ]
                : []),
              { id: 'identidade', label: 'Identidade', tone: organization?.name && organization?.document ? 'ready' : 'needed' },
              { id: 'endereco', label: 'Endereço', tone: organization?.cityCode ? 'ready' : 'needed' },
              { id: 'pix', label: 'PIX', tone: organization?.pixKey ? 'ready' : 'needed' },
              { id: 'sefaz', label: 'SEFAZ', tone: 'ready' },
              { id: 'certificado', label: 'Certificado', tone: certificado?.tone === 'success' ? 'ready' : 'needed' },
            ]}
          />
          <div className="space-y-6">
            <FormSection
              id="sincronizacao"
              title="Sincronização"
              description="O caixa grava neste computador. A nuvem recebe a fila quando a conexão volta."
            >
              <p className="text-sm">
                {syncLabel(syncStatus) ??
                  (syncStatus?.configured
                    ? syncStatus.online
                      ? 'Online'
                      : 'Offline'
                    : 'Nuvem ainda não configurada')}
                {syncStatus ? ` · ${syncStatus.pending} pendente${syncStatus.pending === 1 ? '' : 's'}` : ''}
                {syncStatus?.lastSyncAt ? ` · última vez ${formatLocalDate(syncStatus.lastSyncAt)}` : ''}
              </p>
              {syncStatus?.lastError ? <InlineAlert tone="danger">{syncStatus.lastError}</InlineAlert> : null}
              {syncStatus?.alerts.map((alert) => (
                <InlineAlert key={`${alert.kind}-${alert.createdAt}`} tone="danger">
                  {alert.kind === 'stock'
                    ? `Estoque ficou negativo na sincronização. ${alert.reason}`
                    : `Pagamento duplicado rejeitado. ${alert.reason}`}
                </InlineAlert>
              ))}
              {syncStatus?.backup?.stale ? (
                <InlineAlert tone="danger">O último backup bem-sucedido passou do prazo configurado.</InlineAlert>
              ) : null}
              {syncStatus?.backup?.lowDisk ? (
                <InlineAlert tone="danger">O disco do backup está com pouco espaço.</InlineAlert>
              ) : null}
              {syncStatus?.backup ? (
                <p className="text-sm text-muted">
                  Último backup:{' '}
                  {syncStatus.backup.lastBackupAt
                    ? `${formatLocalDate(syncStatus.backup.lastBackupAt)} · ${syncStatus.backup.lastBackupOk ? 'concluído' : 'falhou'}`
                    : 'ainda não feito'}
                  {syncStatus.backup.nextBackupAt ? ` · próximo ${formatLocalDate(syncStatus.backup.nextBackupAt)}` : ''}
                  {syncStatus.backup.running ? ` · ${syncStatus.backup.phase ?? 'em andamento'}` : ''}
                </p>
              ) : null}
            </FormSection>
            {owner ? (
              <FormSection
                id="computador"
                title="Computador principal"
                description="Marque o computador em que você está. A empresa fica com um único PC base. Quem entra com a mesma organização, e-mail e senha usa os mesmos dados."
                icon={IconDeviceDesktop}
              >
                <div className="space-y-4 sm:col-span-2">
                  <p className="text-sm text-muted">
                    {thisIsBase
                      ? 'Este computador é o PC base.'
                      : organization?.baseComputerName
                        ? `O PC base atual é ${organization.baseComputerName}.`
                        : 'Nenhum computador está marcado como principal.'}
                  </p>
                  <Field
                    id="base-computer-name"
                    label="Nome deste computador"
                    info="Um nome curto para reconhecer a máquina, por exemplo Caixa ou Escritório. Fica gravado na empresa, sem arquivos nem histórico."
                  >
                    <Input
                      id="base-computer-name"
                      value={computerName}
                      maxLength={40}
                      onChange={(event) => setComputerName(event.target.value)}
                    />
                  </Field>
                  <div className="flex flex-wrap gap-3">
                    <Button type="button" disabled={marking || !computerId} onClick={() => void markBaseComputer(false)}>
                      {thisIsBase
                        ? 'Atualizar este PC base'
                        : organization?.baseComputerId
                          ? 'Passar o PC base para este computador'
                          : 'Marcar este computador como principal'}
                    </Button>
                    {thisIsBase ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={marking}
                        onClick={() => void markBaseComputer(true)}
                      >
                        Remover a marcação
                      </Button>
                    ) : null}
                  </div>
                </div>
              </FormSection>
            ) : null}
            <form className="space-y-6" onSubmit={(event) => void save(event)}>
              <FormSection
                id="identidade"
                title="Identidade e regime tributário"
                description="Nome da empresa, CNPJ de quem emite a nota, inscrição estadual e a forma de recolher o imposto."
                icon={IconBuilding}
                disabled={companyLocked}
              >
                <div className="sm:col-span-2">
                  <Field
                    id="company-name"
                    label="Nome da empresa"
                    required
                    info="Nome que aparece no sistema, no login e nos documentos internos. A alteração fica gravada na empresa."
                  >
                    <Input
                      id="company-name"
                      name="name"
                      required
                      minLength={2}
                      maxLength={160}
                      defaultValue={organization?.name ?? ''}
                      disabled={companyLocked}
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field
                    id="company-document"
                    label="CNPJ"
                    info="Número da empresa na Receita, com 14 dígitos. É quem emite a nota. Digite e use Consultar para trazer o endereço. Tem de ser o mesmo CNPJ do certificado."
                  >
                    <DocumentLookup id="company-document" defaultValue={organization?.document ?? ''} disabled={companyLocked} />
                  </Field>
                </div>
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
                <div className="sm:col-span-2">
                  <Field
                    id="company-ibs-cbs"
                    label="IBS e CBS na nota"
                    info="Desligado, a nota continua só com ICMS, PIS e COFINS. Ligado, a emissão passa a exigir o CST 000 e o cClassTrib de cada item e envia o grupo IBS/CBS. Em 2026 a lei fixa 0,1% de IBS da UF, 0% do município e 0,9% de CBS, por fora do total. O código vem do contador: o Kommex não traz a tabela nacional. O Imposto Seletivo não entra neste envio."
                  >
                    <label className="flex min-h-11 items-center gap-3 rounded-2xl border border-border bg-surface-subtle px-4 text-sm" htmlFor="company-ibs-cbs-flag">
                      <input
                        id="company-ibs-cbs-flag"
                        name="ibsCbsEmission"
                        type="checkbox"
                        defaultChecked={organization?.ibsCbsEmission === true}
                        className="size-4 accent-primary"
                      />
                      Enviar IBS e CBS na nota real
                    </label>
                  </Field>
                </div>
              </FormSection>

              <FormSection
                id="endereco"
                title="Localização e endereço"
                description="O CEP completa rua, bairro, cidade, UF e o código IBGE. Confira antes de salvar."
                icon={IconMapPin}
                disabled={companyLocked}
              >
                <Field
                  id="company-zip"
                  label="CEP"
                  info="Oito dígitos do endereço da empresa. Ao completar, a consulta preenche rua, bairro, cidade, UF e o código IBGE. Confira antes de salvar."
                >
                  <ZipLookup id="company-zip" defaultValue={organization?.zipCode ?? ''} disabled={companyLocked} />
                </Field>
                <Field
                  id="company-number"
                  label="Número"
                  info="Número do imóvel no endereço do emitente. Se não houver número, preencha S/N."
                >
                  <Input id="company-number" name="number" defaultValue={organization?.number ?? ''} />
                </Field>
                <div className="sm:col-span-2">
                  <Field
                    id="company-street"
                    label="Logradouro"
                    info="Rua, avenida ou rodovia do emitente, sem o número. A consulta de CEP preenche quando o Correio tem o logradouro."
                  >
                    <Input id="company-street" name="street" defaultValue={organization?.street ?? ''} />
                  </Field>
                </div>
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
                  id="company-state"
                  label="UF"
                  info="Sigla do estado, com duas letras, a mesma da inscrição estadual. Exemplo: SP."
                >
                  <Input id="company-state" name="state" maxLength={2} defaultValue={organization?.state ?? ''} />
                </Field>
                <Field
                  id="company-city-code"
                  label="Código IBGE"
                  info="Sete dígitos do município na tabela do IBGE. A nota recusa a cidade sem ele. A consulta de CEP preenche. Os dois primeiros dígitos precisam bater com a UF."
                >
                  <Input id="company-city-code" name="cityCode" inputMode="numeric" maxLength={7} defaultValue={organization?.cityCode ?? ''} />
                </Field>
              </FormSection>

              <FormSection
                id="pix"
                title="Conta e PIX"
                description="A chave recebe o valor do QR na venda. A conta fica registrada na empresa. O caixa confirma o pagamento depois que o cliente paga no banco."
                icon={IconBuildingBank}
                disabled={companyLocked}
              >
                <Field id="company-bank" label="Banco">
                  <Input id="company-bank" name="bankName" defaultValue={organization?.bankName ?? ''} maxLength={80} />
                </Field>
                <Field id="company-agency" label="Agência">
                  <Input id="company-agency" name="bankAgency" defaultValue={organization?.bankAgency ?? ''} maxLength={10} />
                </Field>
                <Field id="company-account" label="Conta">
                  <Input id="company-account" name="bankAccount" defaultValue={organization?.bankAccount ?? ''} maxLength={20} />
                </Field>
                <Field id="company-account-digit" label="Dígito">
                  <Input
                    id="company-account-digit"
                    name="bankAccountDigit"
                    defaultValue={organization?.bankAccountDigit ?? ''}
                    maxLength={2}
                  />
                </Field>
                <Field id="company-account-type" label="Tipo da conta">
                  <Select id="company-account-type" name="bankAccountType" defaultValue={organization?.bankAccountType ?? ''}>
                    <option value="">Não informado</option>
                    <option value="CORRENTE">Corrente</option>
                    <option value="POUPANCA">Poupança</option>
                  </Select>
                </Field>
                <Field id="company-pix-type" label="Tipo da chave PIX">
                  <Select id="company-pix-type" name="pixKeyType" defaultValue={organization?.pixKeyType ?? ''}>
                    <option value="">Não informado</option>
                    <option value="CPF">CPF</option>
                    <option value="CNPJ">CNPJ</option>
                    <option value="EMAIL">E-mail</option>
                    <option value="PHONE">Telefone</option>
                    <option value="EVP">Chave aleatória</option>
                  </Select>
                </Field>
                <div className="sm:col-span-2">
                  <Field
                    id="company-pix"
                    label="Chave PIX"
                    info="É esta chave que entra no QR da venda. O valor pago no aplicativo do banco segue para ela. Telefone pode ser com DDD; o sistema completa o 55."
                  >
                    <Input id="company-pix" name="pixKey" defaultValue={organization?.pixKey ?? ''} maxLength={77} autoComplete="off" />
                  </Field>
                </div>
              </FormSection>

              <FormSection
                id="sefaz"
                title="Parâmetros fiscais e SEFAZ"
                description="Ambiente, séries e o código de segurança da NFC-e. Produção só depois do credenciamento e do certificado com chave."
                icon={IconShieldCheck}
                disabled={companyLocked}
              >
                <Field
                  id="company-env"
                  label="Ambiente fiscal"
                  info="Homologação manda a nota de teste para a SEFAZ, sem valor fiscal. Produção emite a nota de verdade. Mude para produção só depois do credenciamento no estado e do certificado com chave no arquivo."
                >
                  <div className="space-y-2">
                    <Badge tone={environment === 'PRODUCTION' ? 'success' : 'warning'}>
                      {environment === 'PRODUCTION' ? 'Produção' : 'Homologação'}
                    </Badge>
                    <Select
                      id="company-env"
                      name="fiscalEnvironment"
                      value={environment}
                      onChange={(event) => setEnvironment(event.target.value)}
                    >
                      <option value="HOMOLOGATION">Homologação</option>
                      <option value="PRODUCTION">Produção</option>
                    </Select>
                  </div>
                </Field>
                <Field
                  id="company-nfe"
                  label="Série NF-e"
                  info="Série da nota modelo 55. Começa em 1. Não pode ser a mesma série da NFC-e. Cada modelo tem a própria numeração."
                >
                  <Input id="company-nfe" name="nfeSeries" defaultValue={branch?.nfeSeries ?? '1'} />
                </Field>
                <Field
                  id="company-nfce"
                  label="Série NFC-e"
                  info="Série do cupom, modelo 65. Começa em 100 para não se misturar com a NF-e. A sequência numérica desta série é só da NFC-e."
                >
                  <Input id="company-nfce" name="nfceSeries" defaultValue={branch?.nfceSeries ?? '100'} />
                </Field>
                <Field
                  id="company-nfce-limit"
                  label="Limite da NFC-e"
                  info="Valor máximo de uma NFC-e neste estado. O padrão é 10.000. Acima disso o caixa emite NF-e. Confirme o teto com o contador."
                >
                  <Input
                    id="company-nfce-limit"
                    name="nfceMaxAmount"
                    inputMode="decimal"
                    defaultValue={branch?.nfceMaxAmount ?? '10000.00'}
                  />
                </Field>
                <Field
                  id="company-nfce-contingency-limit"
                  label="Limite em contingência"
                  info="Teto da NFC-e emitida em contingência offline. O padrão é 200.000. Acima disso também segue para NF-e."
                >
                  <Input
                    id="company-nfce-contingency-limit"
                    name="nfceContingencyMaxAmount"
                    inputMode="decimal"
                    defaultValue={branch?.nfceContingencyMaxAmount ?? '200000.00'}
                  />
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
              </FormSection>

              {companyLocked ? (
                <p className="text-sm text-muted">Sua função não altera os dados da empresa.</p>
              ) : (
                <FormActions>
                  <Button type="submit" disabled={saving}>
                    <IconDeviceFloppy className="size-4" />
                    {saving ? 'Salvando...' : 'Salvar empresa'}
                  </Button>
                </FormActions>
              )}
            </form>

            {companyLocked || !branch ? null : (
              <form onSubmit={(event) => void uploadCertificate(event)}>
                <FormSection
                  id="certificado"
                  title="Certificado digital"
                  description="O tipo A1, A2 ou A3 é lido do arquivo. A chave no .pfx permite o servidor assinar."
                  icon={IconKey}
                >
                  <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                    {certificado ? <Badge tone={certificado.tone}>{certificado.label}</Badge> : <Badge>Sem certificado</Badge>}
                    <FieldHelp label="Certificado digital">
                      O tipo A1, A2 ou A3 é lido da política ICP-Brasil do arquivo, não de uma escolha na tela. A1 entra com a chave no .pfx e o servidor assina. A2 assina aqui só se o arquivo trouxer a chave; se a chave estiver só no cartão ou token, o servidor guarda a identificação e não assina. A3 não sai do token: envie o .cer ou .crt público.
                    </FieldHelp>
                    <p className="text-sm text-muted">
                      {certificate
                        ? certificateSummary(certificate)
                        : 'Nenhum certificado nesta filial. Sem um A1, ou um A2 com a chave no arquivo, a emissão continua no teste SANDBOX.'}
                    </p>
                  </div>
                  {certificateNote ? <p className="text-sm text-muted sm:col-span-2">{certificateNote}</p> : null}
                  <Field
                    id="company-pfx"
                    label="Arquivo do certificado"
                    info="A1 ou A2 com chave: .pfx ou .p12 e a senha. A2 só com o certificado, ou A3: .cer ou .crt, sem senha. O sistema lê o tipo na política do certificado."
                  >
                    <input
                      id="company-pfx"
                      name="pfx"
                      type="file"
                      accept=".pfx,.p12,.cer,.crt"
                      className="min-h-11 w-full text-sm text-foreground file:mr-3 file:rounded-xl file:border-0 file:bg-surface-subtle file:px-3 file:py-2"
                    />
                  </Field>
                  <Field
                    id="company-pfx-password"
                    label="Senha do certificado"
                    info="Senha do arquivo .pfx ou .p12. O certificado público do A3, e o A2 que só traz o certificado, não usam senha. Depois de gravar, a senha não volta para a tela."
                  >
                    <Input id="company-pfx-password" name="password" type="password" autoComplete="new-password" />
                  </Field>
                  <div className="sm:col-span-2">
                    <Button type="submit" variant="secondary" disabled={uploading}>
                      {uploading ? 'Validando...' : 'Gravar certificado'}
                    </Button>
                  </div>
                </FormSection>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function certificateStatus(
  certificate: StoredCertificate | null,
): { label: string; tone: 'success' | 'danger' } | null {
  if (!certificate?.notAfter) return null;
  const until = new Date(certificate.notAfter);
  if (Number.isNaN(until.getTime()) || until.getTime() < Date.now()) {
    return { label: 'Vencido', tone: 'danger' };
  }
  return { label: 'Válido', tone: 'success' };
}

function certificateSummary(certificate: StoredCertificate): string {
  const kind = certificate.kind ?? 'certificado';
  const until = formatLocalDate(certificate.notAfter);
  const use =
    certificate.keyMode === 'HARDWARE'
      ? 'A chave fica na mídia, então o servidor não assina.'
      : 'A chave está no arquivo e o servidor assina.';
  return `${kind} de ${certificate.subject}. Válido até ${until}. ${use}`;
}

