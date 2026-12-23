import { NextRequest, NextResponse } from 'next/server';

import { AUTH_COOKIE_NAME } from '@/lib/auth';

export function proxy(request: NextRequest): NextResponse {
  if (request.cookies.has(AUTH_COOKIE_NAME)) return NextResponse.next();

  const loginUrl = new URL('/entrar', request.url);
  loginUrl.searchParams.set('next', `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/clientes/:path*',
    '/produtos/:path*',
    '/fornecedores/:path*',
    '/precos/:path*',
    '/estoque/:path*',
    '/compras/:path*',
    '/vendas/:path*',
    '/devolucoes/:path*',
    '/wms/:path*',
    '/auditoria/:path*',
    '/pdv/:path*',
    '/caixa/:path*',
    '/empresa/:path*',
    '/impressoras/:path*',
    '/cameras',
    '/cameras/:path*',
    '/imprimir/:path*',
    '/usuarios/:path*',
    '/conta',
    '/conta/:path*',
    '/funcoes',
    '/funcoes/:path*',
    '/fiscal/:path*',
    '/financeiro/:path*',
    '/relatorios/:path*',
  ],
};
