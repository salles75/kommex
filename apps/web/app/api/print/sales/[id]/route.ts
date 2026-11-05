import { proxyPdf } from '@/lib/server/pdf-file';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext): Promise<Response> {
  const { id } = await context.params;
  if (!isUuid(id)) return Response.json({ message: 'Venda inválida.' }, { status: 400 });
  return proxyPdf(`/api/v1/printing/sales/${id}/slip`, `nota-pagamento-${id}.pdf`);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
