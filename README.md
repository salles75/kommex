# Kommex

Plataforma multiempresa para catálogo, vendas, estoque e, nas fases seguintes,
PDV e força de vendas. O núcleo transacional já existe; ainda não use dados reais
em produção.

## Stack

- **API:** TypeScript, NestJS, Fastify, Drizzle ORM e PostgreSQL.
- **Web:** Next.js e React.
- **Mobile:** React Native com Expo e SQLite para operação assistida offline.
- **Contratos:** Zod compartilhado entre API, web e mobile.
- **Monorepo:** pnpm workspaces e Turborepo.

## Estrutura

```text
apps/
  api/       API transacional e regras de domínio
  web/       aplicação web e BFF
  mobile/    Android, iOS e tablets
packages/
  contracts/ schemas e tipos compartilhados
```

## Desenvolvimento local

### Requisitos

- Node.js 22 LTS
- pnpm 10
- Docker com Compose

### Inicialização

```bash
cp .env.example .env
```

Substitua todas as entradas `replace-with-*` e, se quiser criar o primeiro
administrador, preencha em conjunto todas as variáveis `APP_BOOTSTRAP_*`.

```bash
pnpm install
docker compose up --build
```

- Web: `http://localhost:3000`
- API: `http://localhost:8081/api/v1`
- Health: `http://localhost:8081/actuator/health`

Para desenvolvimento fora dos containers:

```bash
docker compose up -d database
pnpm dev
```

## Supabase

O Supabase é suportado inicialmente como PostgreSQL gerenciado. Configure
`DATABASE_URL` da API com a connection string do pooler e mantenha as operações
de negócio passando pela API.

O frontend não usa `service_role`, não acessa tabelas diretamente e não deve
receber a connection string. Caso PostgREST seja exposto futuramente, RLS deverá
ser adicionada e testada antes da liberação.

## Verificação

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Segurança

- Nunca envie `.env`, dumps ou credenciais ao repositório.
- O segredo JWT precisa ter pelo menos 64 caracteres aleatórios.
- `APP_SECRETS_KEY` cifra segredos de marketplace e também precisa ter pelo menos 64 caracteres. Ela é independente do JWT. Selos antigos no formato `v1` ainda abrem com a chave JWT; gravações novas usam `v2`.
- Rotacione credenciais que já tenham aparecido em versões anteriores do projeto.
- Multi-tenancy é validada no backend; clientes nunca escolhem o tenant por body.
- Estoque e confirmação de venda são operações transacionais e idempotentes.

Consulte [ARQUITETURA.md](ARQUITETURA.md), [docs/PLANO.md](docs/PLANO.md),
[docs/ROADMAP.md](docs/ROADMAP.md) e [docs/adr/](docs/adr/) antes de ampliar o
domínio.
