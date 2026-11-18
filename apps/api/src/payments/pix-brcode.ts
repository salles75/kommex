import { randomBytes } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import Decimal from 'decimal.js';

import { domainProblem } from '../common/http';
import { money } from '../common/numeric';

export type PixKeyType = 'CPF' | 'CNPJ' | 'EMAIL' | 'PHONE' | 'EVP';

const KEY_TYPES = new Set<PixKeyType>(['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP']);

export function isPixKeyType(value: string): value is PixKeyType {
  return KEY_TYPES.has(value as PixKeyType);
}

export function normalizePixKey(type: string, raw: string): string {
  if (!isPixKeyType(type)) {
    throw domainProblem('PIX_KEY_INVALID', 'Informe o tipo da chave PIX.', HttpStatus.UNPROCESSABLE_ENTITY);
  }
  const key = canonicalPixKey(type, raw);
  if (!key) {
    throw domainProblem('PIX_KEY_INVALID', 'A chave PIX não confere com o tipo escolhido.', HttpStatus.UNPROCESSABLE_ENTITY);
  }
  return key;
}

export function parsePixAmount(raw: string): Decimal {
  const trimmed = raw.trim().replace(/\s/g, '');
  const value = trimmed.includes(',') ? trimmed.replace(/\./g, '').replace(',', '.') : trimmed;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    throw domainProblem(
      'PIX_AMOUNT_INVALID',
      'Informe o valor do Pix com até duas casas.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  const amount = money(value);
  if (amount.lte(0) || amount.gt('999999.99')) {
    throw domainProblem(
      'PIX_AMOUNT_INVALID',
      'O valor do Pix precisa ser maior que zero e de até 999.999,99.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return amount;
}

export function buildPixBrCode(input: {
  key: string;
  merchantName: string;
  merchantCity: string | null;
  amount: Decimal;
  txid?: string;
}): string {
  const txid = input.txid ?? randomBytes(10).toString('hex');
  if (!/^[A-Za-z0-9]{1,25}$/.test(txid)) {
    throw domainProblem('PIX_TXID_INVALID', 'Não foi possível identificar este QR.', HttpStatus.UNPROCESSABLE_ENTITY);
  }
  const merchant = tlv(
    '26',
    tlv('00', 'BR.GOV.BCB.PIX') + tlv('01', input.key),
  );
  const body = [
    tlv('00', '01'),
    tlv('01', '12'),
    merchant,
    tlv('52', '0000'),
    tlv('53', '986'),
    tlv('54', input.amount.toFixed(2)),
    tlv('58', 'BR'),
    tlv('59', pixText(input.merchantName, 25, 'KOMMEX')),
    tlv('60', pixText(input.merchantCity ?? '', 15, 'BRASIL')),
    tlv('62', tlv('05', txid)),
  ].join('');
  const tagged = `${body}6304`;
  return tagged + crc16(tagged);
}

export function pixReceiverName(name: string): string {
  return pixText(name, 25, 'KOMMEX');
}

export function maskPixKey(key: string): string {
  const email = key.split('@');
  if (email.length === 2 && email[0] && email[1]) {
    return `${email[0].slice(0, 2)}***@${email[1]}`;
  }
  const tail = key.slice(-4);
  return `***${tail}`;
}

function canonicalPixKey(type: PixKeyType, raw: string): string | null {
  if (type === 'CPF') {
    const digits = raw.replace(/\D/g, '');
    return digits.length === 11 ? digits : null;
  }
  if (type === 'CNPJ') {
    const digits = raw.replace(/\D/g, '');
    return digits.length === 14 ? digits : null;
  }
  if (type === 'EMAIL') {
    const email = raw.trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 77 ? email : null;
  }
  if (type === 'PHONE') {
    const digits = raw.replace(/\D/g, '');
    const international =
      raw.trim().startsWith('+') || digits.length > 11 ? digits : digits.length >= 10 ? `55${digits}` : '';
    const phone = `+${international}`;
    return /^\+[1-9]\d{10,14}$/.test(phone) ? phone : null;
  }
  const evp = raw.trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(evp) ? evp : null;
}

function pixText(value: string, max: number, fallback: string): string {
  const clean = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  return (clean || fallback).slice(0, max);
}

function tlv(id: string, value: string): string {
  return id + value.length.toString().padStart(2, '0') + value;
}

export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let index = 0; index < payload.length; index += 1) {
    crc ^= payload.charCodeAt(index) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
