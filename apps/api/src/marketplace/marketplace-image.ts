import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { decode, encode } from 'jpeg-js';

import { HttpStatus } from '@nestjs/common';

import { domainProblem } from '../common/http';

export const LISTING_IMAGE_MAX_BYTES = 2_000_000;

const MEDIA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function mediaId(value: string): string | null {
  if (!value.startsWith('media:')) return null;
  const id = value.slice('media:'.length);
  return MEDIA_ID.test(id) ? id : null;
}

export function decodeListingJpeg(content: string): Buffer {
  const normalized = content.replace(/\s/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
    throw domainProblem('MARKETPLACE_IMAGE', 'A foto enviada não pôde ser lida. Escolha o arquivo de novo.', HttpStatus.UNPROCESSABLE_ENTITY);
  }
  const bytes = Buffer.from(normalized, 'base64');
  if (bytes.length < 32 || bytes.length > LISTING_IMAGE_MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw domainProblem(
      'MARKETPLACE_IMAGE',
      'A foto precisa ser JPG e ter no máximo 2 MB. O sistema reduz a imagem antes de guardar.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return reencodeListingJpeg(bytes);
}

export function reencodeListingJpeg(bytes: Buffer): Buffer {
  let decoded: { data: Uint8Array; width: number; height: number };
  try {
    decoded = decode(bytes, { useTArray: true, formatAsRGBA: true });
  } catch {
    throw domainProblem(
      'MARKETPLACE_IMAGE',
      'A foto enviada não pôde ser lida. Escolha um JPG de novo.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  if (!decoded.width || !decoded.height) {
    throw domainProblem(
      'MARKETPLACE_IMAGE',
      'A foto enviada não pôde ser lida. Escolha um JPG de novo.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  const encoded = encode({ data: decoded.data, width: decoded.width, height: decoded.height }, 85);
  const output = Buffer.from(encoded.data);
  if (output.length < 32 || output.length > LISTING_IMAGE_MAX_BYTES || output[0] !== 0xff || output[1] !== 0xd8) {
    throw domainProblem(
      'MARKETPLACE_IMAGE',
      'A foto precisa ser JPG e ter no máximo 2 MB. O sistema reduz a imagem antes de guardar.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return output;
}

export async function assertPublicImageUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw domainProblem('MARKETPLACE_IMAGE', 'Esse link não abre uma foto. Use um endereço que comece com https://.', HttpStatus.UNPROCESSABLE_ENTITY);
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw domainProblem('MARKETPLACE_IMAGE', 'O link da foto precisa começar com https:// e abrir a imagem direto.', HttpStatus.UNPROCESSABLE_ENTITY);
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || isBlockedAddress(host)) {
    throw domainProblem('MARKETPLACE_IMAGE', 'Esse link não é público. A foto precisa estar em um endereço da internet.', HttpStatus.UNPROCESSABLE_ENTITY);
  }
  if (!isIP(host)) {
    const records = await lookup(host, { all: true, verbatim: true }).catch(() => []);
    if (records.length === 0 || records.some((record) => isBlockedAddress(record.address))) {
      throw domainProblem('MARKETPLACE_IMAGE', 'Esse link não é público. A foto precisa estar em um endereço da internet.', HttpStatus.UNPROCESSABLE_ENTITY);
    }
  }
  return url;
}

export function sniffListingImage(type: string, bytes: Uint8Array): boolean {
  const kind = type.split(';')[0]?.trim().toLowerCase();
  if (kind === 'image/jpeg') return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (kind === 'image/png') return bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (kind === 'image/gif') return bytes.length > 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46;
  if (kind === 'image/webp') {
    return bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  }
  return false;
}

function isBlockedAddress(host: string): boolean {
  const version = isIP(host);
  if (version === 4) return isPrivateV4(host);
  if (version === 6) return isPrivateV6(host.toLowerCase());
  return false;
}

function isPrivateV4(host: string): boolean {
  const parts = host.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const a = parts[0];
  const b = parts[1];
  if (a === undefined || b === undefined) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateV6(host: string): boolean {
  const value = host === '::1' ? '::1' : host;
  if (value === '::1' || value === '::') return true;
  return value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80') || value.startsWith('::ffff:127.') || value.startsWith('::ffff:10.') || value.startsWith('::ffff:192.168.') || value.startsWith('::ffff:169.254.');
}
