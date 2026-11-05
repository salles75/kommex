'use client';

import { IconPrinter, IconSearch } from '@tabler/icons-react';
import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { Badge, Card, PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { listarImpressorasQz } from '@/lib/impressao-service';
import { loadPrinters, printerResource, type PrinterView } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

const ROLES: Record<PrinterView['role'], string> = {
  RECEIPT: 'NFC-e / Cupom térmico',
  QUOTE: 'Orçamento',
  INVOICE: 'NF-e / A4',
};

const PAPERS: Record<PrinterView['paper'], string> = {
  THERMAL_58: 'Térmica 58 mm',
  THERMAL_80: 'Térmica 80 mm',
  A4: 'Folha A4',
};

export default function PrintersPage(): React.ReactNode {
  const loader = useCallback(() => loadPrinters(), []);
  const printerWrite = usePermission('organization.write');
  const { data, error, loading, reload } = useResource(loader, printerResource);
  const [role, setRole] = useState<PrinterView['role']>('RECEIPT');
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [qzStatus, setQzStatus] = useState<'idle' | 'connected' | 'missing'>('idle');
  const [qzPrinters, setQzPrinters] = useState<string[]>([]);
  const [chosenQz, setChosenQz] = useState('');
  const [linkRole, setLinkRole] = useState<PrinterView['role']>('RECEIPT');
  const printers = data ?? [];
  const padraoCupom = printers.find((printer) => printer.role === 'RECEIPT' && printer.isDefault && printer.active);
  const padraoNota = printers.find((printer) => printer.role === 'INVOICE' && printer.isDefault && printer.active);

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!printerWrite.allowed) return;
    const form = new FormData(event.currentTarget);
    const host = String(form.get('networkHost') ?? '').trim();
    setSaving(true);
    setFailure(null);
    setSaved(null);
    try {
      await apiFetch('printing/printers', {
        method: 'POST',
        body: JSON.stringify({
          name: String(form.get('name') ?? ''),
          role,
          paper: role === 'INVOICE' ? 'A4' : String(form.get('paper') ?? 'THERMAL_80'),
          copies: Number(form.get('copies') ?? 1),
          isDefault: form.get('isDefault') === 'on',
          ...(chosenQz ? { systemName: chosenQz } : {}),
          ...(role !== 'INVOICE' && host ? { networkHost: host } : {}),
        }),
      });
      event.currentTarget.reset();
      setSaved('Impressora registrada.');
      await reload();
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível registrar a impressora.');
    } finally {
      setSaving(false);
    }
  }

  async function procurarQz() {
    setScanning(true);
    setFailure(null);
    setSaved(null);
    try {
      const names = await listarImpressorasQz();
      setQzPrinters(names);
      setQzStatus('connected');
      setChosenQz((atual) => (atual && names.includes(atual) ? atual : (names[0] ?? '')));
      if (names.length === 0) setSaved('QZ Tray conectado. Nenhuma impressora apareceu neste computador.');
    } catch (caught) {
      setQzStatus('missing');
      setQzPrinters([]);
      setFailure(caught instanceof Error ? caught.message : 'Não foi possível falar com o QZ Tray.');
    } finally {
      setScanning(false);
    }
  }

  async function linkDevice(deviceName: string, deviceRole: PrinterView['role']) {
    if (!printerWrite.allowed || !deviceName) return;
    setFailure(null);
    setSaved(null);
    const existing = printers.find((printer) => printer.role === deviceRole && printer.isDefault);
    try {
      if (existing) {
        await apiFetch(`printing/printers/${existing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ systemName: deviceName, isDefault: true, active: true }),
        });
      } else {
        await apiFetch('printing/printers', {
          method: 'POST',
          body: JSON.stringify({
            name: deviceName.slice(0, 80),
            role: deviceRole,
            paper: deviceRole === 'INVOICE' ? 'A4' : 'THERMAL_80',
            copies: 1,
            isDefault: true,
            systemName: deviceName,
          }),
        });
      }
      setSaved(`${deviceName} vinculada para ${ROLES[deviceRole]}.`);
      await reload();
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível vincular a impressora.');
    }
  }

  async function update(printer: PrinterView, patch: Record<string, unknown>) {
    if (!printerWrite.allowed) return;
    setFailure(null);
    try {
      await apiFetch(`printing/printers/${printer.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await reload();
    } catch (caught) {
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível atualizar a impressora.');
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Impressoras"
        description="NFC-e sai na térmica, em ESC/POS pelo QZ Tray. NF-e e relatórios saem na impressora A4. Cada uso tem a sua impressora padrão."
      />
      {loading ? <LoadingState label="Carregando impressoras..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">{saved}</InlineAlert> : null}

      <div className="grid gap-3 md:grid-cols-2">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Padrão NFC-e</p>
          <p className="mt-1 text-lg font-semibold">{padraoCupom?.name ?? 'Nenhuma térmica padrão'}</p>
          <p className="text-sm text-muted">
            {padraoCupom
              ? `${PAPERS[padraoCupom.paper]} · ${padraoCupom.systemName || padraoCupom.networkHost || 'sem vínculo no computador'}`
              : 'Cupom térmico 58 mm ou 80 mm.'}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Padrão NF-e</p>
          <p className="mt-1 text-lg font-semibold">{padraoNota?.name ?? 'Nenhuma A4 padrão'}</p>
          <p className="text-sm text-muted">
            {padraoNota ? `${PAPERS[padraoNota.paper]} · ${padraoNota.systemName || 'sem vínculo no computador'}` : 'Nota modelo 55 e relatórios em folha.'}
          </p>
        </Card>
      </div>

      {printerWrite.allowed ? (
        <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <IconPrinter className="size-5 text-primary" />
              <h2 className="font-semibold">QZ Tray neste computador</h2>
            </div>
            <Badge tone={qzStatus === 'connected' ? 'success' : qzStatus === 'missing' ? 'danger' : 'neutral'}>
              {qzStatus === 'connected' ? 'Conectado' : qzStatus === 'missing' ? 'Sem conexão' : 'Aguardando'}
            </Badge>
          </div>
          <p className="text-sm text-muted">
            A busca usa o QZ Tray instalado com o Kommex. A NFC-e silenciosa usa a impressora vinculada ao cupom. Sem vínculo, o destino continua sendo o nome ImpressoraTermica.
          </p>
          <div className="grid gap-3 lg:grid-cols-[auto_minmax(0,1fr)_16rem_auto] lg:items-end">
            <Button type="button" variant="secondary" disabled={scanning} onClick={() => void procurarQz()}>
              <IconSearch className="size-4" />
              {scanning ? 'Procurando...' : 'Procurar impressoras'}
            </Button>
            <Field id="qz-printer" label="Impressora encontrada">
              <Select
                id="qz-printer"
                value={chosenQz}
                onChange={(event) => setChosenQz(event.target.value)}
                disabled={qzPrinters.length === 0}
              >
                {qzPrinters.length === 0 ? <option value="">Nenhuma lista ainda</option> : null}
                {qzPrinters.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="qz-role" label="Vincular como">
              <Select id="qz-role" value={linkRole} onChange={(event) => setLinkRole(event.target.value as PrinterView['role'])}>
                <option value="RECEIPT">NFC-e (cupom térmico)</option>
                <option value="INVOICE">NF-e / A4</option>
              </Select>
            </Field>
            <Button type="button" disabled={!chosenQz} onClick={() => void linkDevice(chosenQz, linkRole)}>
              Vincular
            </Button>
          </div>
        </Card>
      ) : (
        <p className="text-sm text-muted">Sua função não cadastra nem altera impressoras.</p>
      )}

      {data && printerWrite.allowed ? (
        <form className="grid gap-4 rounded-2xl border border-border bg-surface p-4 sm:p-5 md:grid-cols-2" onSubmit={(event) => void create(event)}>
          <h2 className="font-semibold md:col-span-2">Cadastrar impressora</h2>
          <Field id="printer-name" label="Nome da impressora" required>
            <Input id="printer-name" name="name" required maxLength={80} placeholder="Caixa 80 mm" />
          </Field>
          <Field id="printer-role" label="Tipo de uso">
            <Select id="printer-role" value={role} onChange={(event) => setRole(event.target.value as PrinterView['role'])}>
              <option value="RECEIPT">NFC-e (cupom térmico)</option>
              <option value="INVOICE">NF-e / A4 (documentos)</option>
              <option value="QUOTE">Orçamento</option>
            </Select>
          </Field>
          <Field id="printer-paper" label="Modelo de papel">
            {role === 'INVOICE' ? (
              <Input id="printer-paper" value="Folha A4" readOnly />
            ) : (
              <Select id="printer-paper" name="paper" defaultValue="THERMAL_80">
                <option value="THERMAL_80">Térmica 80 mm</option>
                <option value="THERMAL_58">Térmica 58 mm</option>
              </Select>
            )}
          </Field>
          <Field id="printer-copies" label="Número de vias">
            <Input id="printer-copies" name="copies" type="number" min="1" max="5" defaultValue="1" required />
          </Field>
          {role === 'INVOICE' ? null : (
            <Field
              id="printer-host"
              label="IP da térmica"
              info="Opcional. Porta 9100, para o cupom sair pela rede quando o QZ Tray não estiver aberto."
            >
              <Input id="printer-host" name="networkHost" placeholder="192.168.0.50" maxLength={80} />
            </Field>
          )}
          <label className="flex min-h-11 items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" name="isDefault" className="size-4 accent-primary" />
            Usar como padrão deste uso
          </label>
          <div className="flex md:col-span-2 md:justify-end">
            <Button type="submit" disabled={saving}>
              {saving ? 'Salvando...' : 'Registrar'}
            </Button>
          </div>
        </form>
      ) : null}

      {data ? (
        <div className="overflow-x-auto rounded-2xl border border-border bg-surface">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-surface-subtle text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Nome</th>
                <th className="px-4 py-3 font-semibold">Uso</th>
                <th className="px-4 py-3 font-semibold">Papel</th>
                <th className="px-4 py-3 font-semibold">Vias</th>
                <th className="px-4 py-3 font-semibold">Vínculo</th>
                <th className="px-4 py-3 text-right font-semibold">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {printers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-muted">
                    Nenhuma impressora cadastrada.
                  </td>
                </tr>
              ) : null}
              {printers.map((printer) => (
                <tr key={printer.id} className="align-top">
                  <td className="px-4 py-3">
                    <p className="font-medium">{printer.name}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {printer.isDefault && printer.role === 'RECEIPT' ? <Badge tone="success">Padrão NFC-e</Badge> : null}
                      {printer.isDefault && printer.role === 'INVOICE' ? <Badge tone="success">Padrão NF-e</Badge> : null}
                      {printer.isDefault && printer.role === 'QUOTE' ? <Badge>Padrão orçamento</Badge> : null}
                      {!printer.active ? <Badge tone="warning">Inativa</Badge> : null}
                    </div>
                  </td>
                  <td className="px-4 py-3">{ROLES[printer.role]}</td>
                  <td className="px-4 py-3">{PAPERS[printer.paper]}</td>
                  <td className="px-4 py-3 tabular-nums">{printer.copies}</td>
                  <td className="px-4 py-3 text-muted">
                    {printer.systemName || (printer.networkHost ? `${printer.networkHost}:${printer.networkPort ?? 9100}` : 'Sem vínculo')}
                  </td>
                  <td className="px-4 py-3">
                    {printerWrite.allowed ? (
                      <div className="flex flex-wrap justify-end gap-2">
                        {printer.role !== 'INVOICE' ? (
                          <Input
                            key={`${printer.id}-${printer.networkHost ?? ''}`}
                            aria-label={`IP de ${printer.name}`}
                            className="w-36"
                            defaultValue={printer.networkHost ?? ''}
                            placeholder="IP"
                            maxLength={80}
                            onBlur={(event) => {
                              const next = event.target.value.trim();
                              if (next === (printer.networkHost ?? '')) return;
                              void update(printer, { networkHost: next === '' ? null : next });
                            }}
                          />
                        ) : null}
                        {printer.active && !printer.isDefault ? (
                          <Button type="button" variant="secondary" onClick={() => void update(printer, { isDefault: true })}>
                            Tornar padrão
                          </Button>
                        ) : null}
                        <Button type="button" variant="ghost" onClick={() => void update(printer, { active: !printer.active })}>
                          {printer.active ? 'Desativar' : 'Ativar'}
                        </Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
