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

export default function PrintersPage(): React.ReactNode {
  const loader = useCallback(() => loadPrinters(), []);
  const printerWrite = usePermission('organization.write');
  const { data, error, loading, reload } = useResource(loader, printerResource);
  const [role, setRole] = useState<PrinterView['role']>('RECEIPT');
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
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
        description="Cupom e orçamento saem na térmica. A nota do distribuidor sai em folha A4. O navegador escolhe o equipamento na impressão."
      />
      {loading ? <LoadingState label="Carregando impressoras..." /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}
      {failure ? <InlineAlert tone="danger">{failure}</InlineAlert> : null}
      {saved ? <InlineAlert tone="success">{saved}</InlineAlert> : null}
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
