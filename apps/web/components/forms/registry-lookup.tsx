'use client';

import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/fields';
import { lookupCnpj, lookupZipCode, type AddressLookup, type CompanyLookup } from '@/lib/brazil-lookup';
import { maskDocument, maskPhone, maskZipCode, onlyDigits } from '@/lib/form-utils';

function fieldOf(form: HTMLFormElement, name: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  const named = form.elements.namedItem(name);
  const field = named instanceof RadioNodeList ? named[0] : named;
  if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) {
    return field;
  }
  return null;
}

function writeField(
  form: HTMLFormElement,
  name: string,
  value: string,
  overwrite: boolean,
): void {
  const field = fieldOf(form, name);
  if (!field || !value) return;
  if (!overwrite && field.value.trim()) return;
  field.value = value;
}

function applyAddress(form: HTMLFormElement, address: AddressLookup, overwriteStreet: boolean): void {
  const zipCode = maskZipCode(address.zipCode);
  writeField(form, 'zipCode', zipCode, true);
  writeField(form, 'street', address.street, overwriteStreet);
  writeField(form, 'complement', address.complement, false);
  writeField(form, 'district', address.district, overwriteStreet);
  writeField(form, 'city', address.city, overwriteStreet);
  writeField(form, 'cityCode', address.cityCode, true);
  writeField(form, 'state', address.state, overwriteStreet);
  writeField(form, 'country', 'Brasil', false);
  form.dispatchEvent(new CustomEvent('kommex-fill', { detail: { zipCode } }));
}

function applyCompany(form: HTMLFormElement, company: CompanyLookup): void {
  writeField(form, 'name', company.legalName, true);
  writeField(form, 'tradeName', company.tradeName, true);
  writeField(form, 'email', company.email, false);
  writeField(form, 'phone', company.phone ? maskPhone(company.phone) : '', false);
  writeField(form, 'number', company.number, false);
  writeField(form, 'kind', 'COMPANY', true);
  applyAddress(form, company, true);
}

export function DocumentLookup({
  id,
  name = 'document',
  defaultValue = '',
  disabled = false,
}: {
  id: string;
  name?: string;
  defaultValue?: string;
  disabled?: boolean;
}): React.ReactNode {
  const [value, setValue] = useState(maskDocument(defaultValue));
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<'muted' | 'danger'>('muted');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const digits = onlyDigits(value);

  async function consult(event: React.MouseEvent<HTMLButtonElement>) {
    const form = event.currentTarget.form;
    if (!form || digits.length !== 14) {
      setTone('danger');
      setMessage('Informe os 14 dígitos do CNPJ para consultar.');
      return;
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage(null);
    try {
      const company = await lookupCnpj(digits, controller.signal);
      if (controller.signal.aborted) return;
      if (!company) {
        setTone('danger');
        setMessage('CNPJ não encontrado.');
        return;
      }
      applyCompany(form, company);
      if (!company.street && company.zipCode.length === 8) {
        const address = await lookupZipCode(company.zipCode, controller.signal);
        if (!controller.signal.aborted && address) applyAddress(form, address, true);
      }
      const inactive = company.registrationStatus && !/^ativa$/i.test(company.registrationStatus);
      setTone(inactive ? 'danger' : 'muted');
      setMessage(
        inactive
          ? `Dados preenchidos. Situação cadastral: ${company.registrationStatus}.`
          : 'Dados do CNPJ preenchidos.',
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setTone('danger');
      setMessage('Não foi possível consultar o CNPJ agora.');
    } finally {
      if (request.current === controller) setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={id}
          name={name}
          value={value}
          disabled={disabled}
          inputMode="numeric"
          autoComplete="off"
          className="min-w-0 flex-1"
          onChange={(event) => {
            setValue(maskDocument(event.target.value));
            setMessage(null);
          }}
        />
        <Button
          type="button"
          variant="secondary"
          className="shrink-0"
          disabled={disabled || busy || digits.length !== 14}
          onClick={(event) => void consult(event)}
        >
          {busy ? 'Consultando...' : 'Consultar CNPJ'}
        </Button>
      </div>
      {message ? (
        <p className={tone === 'danger' ? 'text-sm text-danger' : 'text-sm text-muted'}>{message}</p>
      ) : digits.length > 0 && digits.length < 14 ? (
        <p className="text-sm text-muted">A consulta automática vale para CNPJ, com 14 dígitos.</p>
      ) : null}
    </div>
  );
}

export function ZipLookup({
  id,
  name = 'zipCode',
  defaultValue = '',
  disabled = false,
}: {
  id: string;
  name?: string;
  defaultValue?: string;
  disabled?: boolean;
}): React.ReactNode {
  const [value, setValue] = useState(maskZipCode(defaultValue));
  const [message, setMessage] = useState<string | null>(null);
  const [tone, setTone] = useState<'muted' | 'danger'>('muted');
  const request = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const last = useRef(onlyDigits(defaultValue).length === 8 ? onlyDigits(defaultValue) : '');

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const onFill = (event: Event) => {
      const zipCode = (event as CustomEvent<{ zipCode?: string }>).detail.zipCode;
      if (!zipCode) return;
      const masked = maskZipCode(zipCode);
      last.current = onlyDigits(masked);
      setValue(masked);
    };
    form.addEventListener('kommex-fill', onFill);
    return () => form.removeEventListener('kommex-fill', onFill);
  }, []);

  async function lookup(form: HTMLFormElement, zip: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setTone('muted');
    setMessage('Consultando CEP...');
    try {
      const address = await lookupZipCode(zip, controller.signal);
      if (controller.signal.aborted) return;
      if (!address) {
        setTone('danger');
        setMessage('CEP não encontrado.');
        return;
      }
      applyAddress(form, address, true);
      setTone('muted');
      setMessage('Endereço preenchido pelo CEP.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setTone('danger');
      setMessage('Não foi possível consultar o CEP agora.');
    }
  }

  return (
    <div className="space-y-2">
      <Input
        ref={inputRef}
        id={id}
        name={name}
        value={value}
        disabled={disabled}
        inputMode="numeric"
        autoComplete="postal-code"
        onChange={(event) => {
          const next = maskZipCode(event.target.value);
          setValue(next);
          const zip = onlyDigits(next);
          const form = event.currentTarget.form;
          if (zip.length !== 8) {
            last.current = '';
            setMessage(null);
            return;
          }
          if (!form || zip === last.current) return;
          last.current = zip;
          void lookup(form, zip);
        }}
      />
      {message ? (
        <p className={tone === 'danger' ? 'text-sm text-danger' : 'text-sm text-muted'}>{message}</p>
      ) : null}
    </div>
  );
}
