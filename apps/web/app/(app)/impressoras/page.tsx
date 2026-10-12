'use client';

import { useCallback, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorState, InlineAlert, LoadingState } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page';
import { usePermission } from '@/lib/access';
import { ApiError, apiFetch } from '@/lib/api';
import { loadPrinters, printerResource, type PrinterView } from '@/lib/screen-data';
import { useResource } from '@/lib/use-resource';

const ROLES: Record<PrinterView['role'], string> = {
  RECEIPT: 'Cupom',
  QUOTE: 'Orçamento',
  INVOICE: 'Nota grande',
};

const PAPERS: Record<PrinterView['paper'], string> = {
  THERMAL_58: 'Térmica 58 mm',
  THERMAL_80: 'Térmica 80 mm',
  A4: 'Folha A4',
};

type PrinterConnection = 'USB' | 'WIRELESS' | 'NETWORK' | 'LOCAL';

interface HostDevice {
  name: string;
  portName: string;
  connection: PrinterConnection;
  usb: boolean;
  online: boolean;
}

const CONNECTIONS: Record<PrinterConnection, string> = {
  USB: 'USB',
  WIRELESS: 'Sem fio',
  NETWORK: 'Rede',
  LOCAL: 'Instalada',
};

export default function PrintersPage(): React.ReactNode {
  const loader = useCallback(() => loadPrinters(), []);
  const printerWrite = usePermission('organization.write');
  const { data, error, loading, reload } = useResource(loader, printerResource);
  const [role, setRole] = useState<PrinterView['role']>('RECEIPT');
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [devices, setDevices] = useState<HostDevice[]>([]);
  const [searched, setSearched] = useState(false);
  const [scanning, setScanning] = useState(false);
  const paper = role === 'INVOICE' ? 'A4' : 'THERMAL_80';

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!printerWrite.allowed) return;
    const form = new FormData(event.currentTarget);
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

  async function scanDevices() {
    setScanning(true);
    setFailure(null);
    setSaved(null);
    try {
      const found = await apiFetch<{ printers: HostDevice[]; notice: string | null }>('printing/devices');
      setDevices(found.printers);
      setSearched(true);
      if (found.notice) setFailure(found.notice);
      else if (found.printers.length === 0) setSaved('Nenhuma impressora instalada neste computador.');
    } catch (caught) {
      setSearched(true);
      setFailure(caught instanceof ApiError ? caught.message : 'Não foi possível procurar impressoras.');
    } finally {
      setScanning(false);
    }
  }

  async function linkDevice(deviceName: string, deviceRole: PrinterView['role']) {
    if (!printerWrite.allowed) return;
    setFailure(null);
    setSaved(null);
    const existing = (data ?? []).find((printer) => printer.role === deviceRole && printer.isDefault);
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
      setSaved(`${deviceName} vinculada para ${ROLES[deviceRole].toLowerCase()}.`);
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
        description="A nota sai na impressora vinculada. USB ou sem fio, se já estiver instalada neste computador, aparece na busca."
      />
      {loading ? <LoadingState label="Carregando impressoras..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">{saved}</InlineAlert> : null}
      {printerWrite.allowed ? (
        <section className="surface-enter rounded-xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">Impressoras deste computador</h2>
            <Button type="button" variant="secondary" disabled={scanning} onClick={() => void scanDevices()}>
              {scanning ? 'Procurando...' : 'Procurar impressoras'}
            </Button>
          </div>
          {devices.length === 0 ? (
            <p className="mt-3 text-sm text-muted">
              {searched
                ? 'Nenhuma impressora instalada apareceu.'
                : 'Nenhuma busca ainda. Instale a impressora no Windows e procure de novo.'}
            </p>
          ) : (
            <ul className="mt-3 divide-y">
              {devices.map((device) => (
                <li key={device.name} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-medium">
                      {device.name}
                      {' · '}
                      {CONNECTIONS[device.connection] ?? 'Instalada'}
                      {!device.online ? ' · offline' : ''}
                    </p>
                    <p className="text-muted">{device.portName || 'Porta não informada'}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="secondary" onClick={() => void linkDevice(device.name, 'RECEIPT')}>
                      Vincular cupom
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => void linkDevice(device.name, 'INVOICE')}>
                      Vincular nota
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
      {data ? (
        <>
      {printerWrite.allowed ? (
      <form className="surface-enter grid gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2" onSubmit={(event) => void create(event)}>
        <Field id="printer-name" label="Nome" required>
          <Input id="printer-name" name="name" required maxLength={80} placeholder="Caixa 80 mm" />
        </Field>
        <Field id="printer-role" label="Uso">
          <Select id="printer-role" value={role} onChange={(event) => setRole(event.target.value as PrinterView['role'])}>
            <option value="RECEIPT">Cupom</option>
            <option value="QUOTE">Orçamento</option>
            <option value="INVOICE">Nota grande</option>
          </Select>
        </Field>
        <Field id="printer-paper" label="Papel">
          {role === 'INVOICE' ? (
            <Input id="printer-paper" value="Folha A4" readOnly />
          ) : (
            <Select id="printer-paper" name="paper" defaultValue={paper}>
              <option value="THERMAL_80">Térmica 80 mm</option>
              <option value="THERMAL_58">Térmica 58 mm</option>
            </Select>
          )}
        </Field>
        <Field id="printer-copies" label="Vias">
          <Input id="printer-copies" name="copies" type="number" min="1" max="5" defaultValue="1" required />
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="isDefault" />
          Usar como padrão deste tipo
        </label>
        <div className="flex sm:col-span-2 sm:justify-end">
          <Button type="submit" disabled={saving}>
            {saving ? 'Salvando...' : 'Registrar'}
          </Button>
        </div>
      </form>
      ) : (
        <p className="text-sm text-muted">Sua função não cadastra nem altera impressoras.</p>
      )}
      <ul className="surface-enter divide-y rounded-xl border border-border bg-surface">
        {data.length === 0 ? (
          <li className="px-4 py-3 text-sm text-muted">Nenhuma impressora cadastrada.</li>
        ) : null}
        {data.map((printer) => (
          <li key={printer.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div>
              <p className="font-medium">
                {printer.name}
                {printer.isDefault ? ' · padrão' : ''}
                {!printer.active ? ' · inativa' : ''}
              </p>
              <p className="text-muted">
                {ROLES[printer.role]} · {PAPERS[printer.paper]} · {printer.copies} via(s)
                {printer.systemName ? ` · ${printer.systemName}` : ' · sem impressora vinculada'}
              </p>
            </div>
            {printerWrite.allowed ? (
            <div className="flex gap-2">
              {printer.active && !printer.isDefault ? (
                <Button type="button" variant="secondary" onClick={() => void update(printer, { isDefault: true })}>
                  Tornar padrão
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                onClick={() => void update(printer, { active: !printer.active })}
              >
                {printer.active ? 'Desativar' : 'Ativar'}
              </Button>
            </div>
            ) : null}
          </li>
        ))}
      </ul>
        </>
      ) : null}
    </div>
  );
}
