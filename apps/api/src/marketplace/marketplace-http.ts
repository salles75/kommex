import { HttpStatus } from '@nestjs/common';

import { domainProblem } from '../common/http';

export function marketplaceSignal(): AbortSignal {
  return AbortSignal.timeout(20_000);
}

export async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { message: text.slice(0, 300) };
  } catch {
    return { message: text.slice(0, 300) };
  }
}

export function remoteMessage(body: Record<string, unknown>, fallback: string): string {
  const message = typeof body.message === 'string' ? body.message : '';
  const error = typeof body.error === 'string' ? body.error : '';
  const cause = Array.isArray(body.cause)
    ? body.cause
        .map((item) =>
          item && typeof item === 'object' && 'message' in item && typeof item.message === 'string'
            ? item.message
            : '',
        )
        .filter(Boolean)
        .join(' ')
    : '';
  return [message, cause, error].filter(Boolean).join(' — ').slice(0, 300) || fallback;
}

export function rejected(channel: 'Mercado Livre' | 'Shopee', detail: string): never {
  throw domainProblem(
    'MARKETPLACE_REJECTED',
    `${channel} recusou a operação: ${detail}`.slice(0, 400),
    HttpStatus.CONFLICT,
  );
}
