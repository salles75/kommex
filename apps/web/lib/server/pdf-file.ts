import 'server-only';

import { authenticatedBackendRequest, backendUnavailable, passthrough } from '@/lib/server/backend';

export async function proxyPdf(upstreamPath: string, fallbackName: string): Promise<Response> {
  try {
    const upstream = await authenticatedBackendRequest(upstreamPath);
    if (!upstream.ok) return passthrough(upstream);
    const payload = (await upstream.json()) as { fileName?: unknown; contentBase64?: unknown };
    if (typeof payload.contentBase64 !== 'string' || payload.contentBase64.length === 0) {
      return Response.json({ message: 'A nota não retornou um arquivo.' }, { status: 502 });
    }
    const bytes = Buffer.from(payload.contentBase64, 'base64');
    const fileName = sanitizeFileName(typeof payload.fileName === 'string' ? payload.fileName : fallbackName);
    return new Response(bytes, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return backendUnavailable(error);
  }
}

function sanitizeFileName(value: string): string {
  const cleaned = value.replace(/[\r\n"]/g, '').trim();
  return cleaned.length > 0 ? cleaned : 'nota.pdf';
}
