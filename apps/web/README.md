# Kommex Web

Frontend empresarial do monorepo Kommex, construído com Next.js App Router,
React, TypeScript strict e Tailwind CSS.

## Requisitos

- Node.js 22+
- workspace raiz configurado com `apps/*` e `packages/*`
- pacote `@kommex/contracts`
- API Kommex disponível

O adaptador `lib/contract-types.ts` espera que `@kommex/contracts` exporte:

- `LoginRequest` e `AuthResponse`
- `CreateCustomerRequest`
- `CreateProductRequest`
- `CreateInventoryMovementRequest`
- `CreateSalesOrderRequest`

Esses tipos são a fonte dos payloads enviados pelo web. As respostas de leitura
são convertidas em view models tolerantes aos nomes documentados pela API, sem
gerar dados fictícios quando campos obrigatórios estão ausentes.

## Configuração

Crie `apps/web/.env.local`:

```bash
BACKEND_URL=http://localhost:3001
```

`BACKEND_URL` é exclusivamente server-side. Não crie uma variante
`NEXT_PUBLIC_`: o navegador acessa somente os Route Handlers do BFF.

## Desenvolvimento

A partir da raiz do monorepo:

```bash
pnpm install
pnpm --filter @kommex/web dev
```

Verificações:

```bash
pnpm --filter @kommex/web lint
pnpm --filter @kommex/web typecheck
pnpm --filter @kommex/web test
pnpm --filter @kommex/web build
```

## Autenticação e BFF

- `POST /api/auth/login` encaminha para `/api/v1/auth/login` e grava o JWT em
  cookie `HttpOnly`, `SameSite=Lax` e `Secure` em produção.
- `GET /api/auth/session` consulta `/api/v1/me` com o token server-side.
- `POST /api/auth/logout` invalida o cookie local.
- `/api/backend/[...path]` encaminha métodos autenticados para `/api/v1/*`,
  preservando status e corpo.
- `proxy.ts` (convenção atual do Next.js 16 para o antigo middleware) faz a
  proteção preliminar das rotas pela presença do cookie. A API continua sendo
  a fonte final de autorização.

## Docker

O Dockerfile usa o contexto da raiz do monorepo:

```bash
docker build -f apps/web/Dockerfile -t kommex-web .
docker run --rm -p 3000:3000 \
  -e BACKEND_URL=http://api:3001 \
  kommex-web
```

O runtime utiliza o artefato `standalone` e executa como usuário não-root.
