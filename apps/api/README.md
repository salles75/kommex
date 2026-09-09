# Kommex API

API modular em NestJS/Fastify, Node 22, Drizzle ORM e PostgreSQL. Todo acesso de
negócio é isolado por `organization_id`, derivado exclusivamente do JWT.

## Módulos

- `identity`: login, Argon2 e JWT HS256
- `tenants`: contexto autenticado e bootstrap opcional
- `customers`, `catalog`, `inventory`, `sales`, `dashboard`
- `audit`: eventos append-only

O ledger `inventory_movements` e `audit_events` são imutáveis por trigger. Movimentos
e confirmação de pedidos usam transação, locks do PostgreSQL e chaves de
idempotência.

## Ambiente

Obrigatórias:

```text
DATABASE_URL=postgresql://user:password@host:5432/database
APP_JWT_SECRET=<segredo-aleatorio-com-pelo-menos-32-caracteres>
```

Opcionais:

```text
PORT=8080
APP_JWT_ISSUER=kommex-api
APP_JWT_EXPIRATION_SECONDS=28800
APP_CORS_ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
```

O bootstrap só é executado quando **todas** as variáveis abaixo existem. Não há
senha padrão:

```text
APP_BOOTSTRAP_ORGANIZATION_NAME=Acme
APP_BOOTSTRAP_ORGANIZATION_SLUG=acme
APP_BOOTSTRAP_BRANCH_NAME=Main
APP_BOOTSTRAP_ADMIN_NAME=Administrator
APP_BOOTSTRAP_ADMIN_EMAIL=admin@example.com
APP_BOOTSTRAP_ADMIN_PASSWORD=<senha-forte>
```

Ele cria organização, filial, warehouse padrão, usuário e membership `OWNER` de
forma idempotente.

## Execução

Os comandos são executados a partir da raiz do monorepo após a criação do
`pnpm-workspace.yaml` raiz:

```bash
pnpm install
pnpm --filter @kommex/contracts build
pnpm --filter @kommex/api build
pnpm --filter @kommex/api test
pnpm --filter @kommex/api dev
```

Build da imagem (o contexto precisa ser a raiz para incluir `packages/contracts`):

```bash
docker build -f apps/api/Dockerfile -t kommex-api .
docker run --rm -p 8080:8080 \
  -e DATABASE_URL='postgresql://user:password@host.docker.internal:5432/kommex' \
  -e APP_JWT_SECRET='<segredo-forte>' \
  kommex-api
```

As migrations versionadas em `src/database/migrations` são aplicadas no startup
sob advisory lock e têm checksum para impedir alteração retroativa.

## Endpoints

Todos usam o prefixo `/api/v1`, exceto o health check.

- `POST /api/v1/auth/login` — público
- `GET /api/v1/me`
- `GET /api/v1/dashboard`
- `GET|POST /api/v1/customers`
- `GET|POST /api/v1/products`
- `GET /api/v1/inventory/stock`
- `POST /api/v1/inventory/movements`
- `GET|POST /api/v1/sales/orders`
- `POST /api/v1/sales/orders/:id/confirm`
- `GET /actuator/health` — público

Erros seguem Problem Details (`application/json` com `type`, `title`, `status`,
`detail`, `instance`; validações incluem `errors`).

## PostgreSQL local e Supabase

O schema usa somente recursos padrão do PostgreSQL e não referencia `auth.users`.
Em Supabase, use uma conexão PostgreSQL de servidor, com TLS na `DATABASE_URL`
quando exigido. Estas tabelas **não devem ser expostas pelo PostgREST**: o único
canal suportado é esta API. Use credencial de banco exclusiva, mantenha o schema
fora da configuração de schemas expostos e nunca envie essa credencial ao web ou
mobile.

## Testes

`test/api.integration.spec.ts` sobe PostgreSQL 16 via Testcontainers e cobre:

- login válido e senha inválida;
- isolamento de customers entre organizações pelo JWT;
- idempotência do movimento;
- baixa de estoque e confirmação idempotente da venda.

Docker precisa estar disponível para executar a suíte de integração.
