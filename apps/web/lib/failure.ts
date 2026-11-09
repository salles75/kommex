import { ApiError } from '@/lib/api';

const details = new Map<string, string>();

export function detailFor(message: string): string | null {
  const detail = details.get(message);
  return detail && detail !== message ? detail : null;
}

export function describeFailure(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) {
    remember(caught.message || fallback, caught.detail);
    return caught.message || fallback;
  }
  if (caught instanceof Error) {
    if (plainMessage(caught.message)) {
      remember(caught.message, null);
      return caught.message;
    }
    const digest = digestOf(caught);
    const stack = caught.stack?.trim();
    const detail = [digest ? `Referência: ${digest}` : '', stack || `${caught.name}: ${caught.message}`]
      .filter(Boolean)
      .join('\n');
    remember(fallback, detail);
    return fallback;
  }
  if (typeof caught === 'string' && plainMessage(caught)) {
    remember(caught, null);
    return caught;
  }
  remember(fallback, caught == null ? null : String(caught));
  return fallback;
}

function remember(message: string, detail: string | null): void {
  if (detail && detail.trim() && detail.trim() !== message.trim()) details.set(message, detail.trim());
  else details.delete(message);
}

function digestOf(error: Error): string | null {
  const digest = (error as Error & { digest?: unknown }).digest;
  return typeof digest === 'string' && digest.trim() ? digest.trim() : null;
}

function plainMessage(message: string): boolean {
  if (!message.trim() || message.includes('\n')) return false;
  if (/[áàâãéêíóôõúç]/i.test(message)) return true;
  return /\b(não|nao|senha|campo|estoque|venda|cliente|caixa|nota|produto|permiss|invalido|informe|confira|tente|impressora|deposito|usuario|funcao|função)\b/i.test(
    message,
  );
}
