# Arquitetura do Kommex

## Princípios

1. **Monólito modular antes de microserviços.** Vendas e estoque precisam de
   consistência transacional; distribuição prematura dificultaria isso.
2. **API como autoridade.** Web e mobile não calculam preço final, permissão,
   saldo ou confirmação de venda.
3. **Multiempresa desde a origem.** Toda entidade de negócio pertence a uma
   organização e, quando aplicável, a uma filial.
4. **PostgreSQL portável.** A mesma aplicação funciona com PostgreSQL local ou
   hospedado no Supabase.
5. **Offline explícito.** Cache e fila local não significam sucesso no servidor.
   Estoque e venda permanecem pendentes até confirmação remota.
6. **Contratos versionados.** Zod define os limites de entrada e saída usados
   pela API e pelos clientes TypeScript.

## Visão geral

```mermaid
flowchart LR
  W[Next.js Web] --> B[BFF Next.js]
  M[Expo Mobile] --> A[NestJS API]
  B --> A
  A --> P[(PostgreSQL local)]
  C[Outro computador] --> P2[(PostgreSQL local)]
  C -. mesma fila, mesmo id .-> A
  A -. só o principal publica .-> S[(Supabase Postgres)]
  M --> L[(SQLite local)]
  L -. fila idempotente .-> A
```

O BFF web mantém o token em cookie `HttpOnly`. O aplicativo móvel usa o cofre
seguro do sistema operacional. Nenhum cliente recebe credenciais do banco.

## Aplicações

### `apps/api`

Responsável por autenticação, autorização, tenancy, transações e auditoria.
Módulos no processo:

- `identity` e `tenants`
- `customers`
- `suppliers` e `purchases`
- `catalog`
- `inventory`
- `sales` (`SalesService` é o dono do pedido)
- `pricing`
- `credit` (`CreditService` decide limite na confirmação)
- `returns`
- `wms` (separação, conferência e expedição)
- `cash` (caixa e pagamento)
- `finance` (títulos)
- `fiscal` (snapshot e sandbox de homologação; sem emissão legal)
- `marketplace` (Mercado Livre, Shopee e outbox de estoque)
- `printing`, `reports`, `dashboard` e `audit`

Emissão fiscal própria e portal B2B continuam fora. O estado por fase está no
[roadmap](docs/ROADMAP.md).

Os módulos vivem no mesmo processo, mas não acessam tabelas internas uns dos
outros de forma arbitrária. Integrações ocorrem por serviços públicos do módulo
e transações coordenadas.

### `apps/web`

Aplicação administrativa para gestão, operação de retaguarda e PDV em navegador.
Route handlers funcionam como BFF e escondem o token do JavaScript do navegador.

### `apps/mobile`

Aplicação Android/iOS para vendedores e tablets. SQLite mantém cache e comandos
pendentes. Comandos possuem chave de idempotência e estados visíveis ao usuário.

## Dados e multi-tenancy

- IDs globais usam UUID.
- Valores monetários e quantidades usam `numeric`, nunca ponto flutuante.
- Relacionamentos de negócio incluem `organization_id`.
- O tenant é extraído da identidade autenticada, não da requisição do cliente.
- Queries e constraints impedem referências entre organizações.
- Datas persistidas usam `timestamptz` em UTC.

O Supabase é tratado como PostgreSQL gerenciado. A API usa uma role própria e
não expõe PostgREST no primeiro estágio. Se acesso direto for introduzido, todas
as tabelas expostas deverão ter RLS, políticas por operação e testes cruzados
entre organizações.

## Estoque

`inventory_movements` é a razão imutável. `stock_balances` é uma projeção
transacional por produto e depósito.

Uma movimentação:

1. valida tenant, produto, depósito e idempotência;
2. bloqueia o saldo afetado;
3. impede saldo negativo conforme política;
4. grava movimento e novo saldo na mesma transação;
5. registra auditoria.

Uma venda confirmada baixa estoque na mesma transação. Repetir a confirmação não
duplica a baixa.

## Operação offline e sincronização

Há três níveis:

1. **Mobile:** SQLite guarda leitura e fila de comandos. Não é uma cópia do Postgres.
2. **Loja instalada:** cada computador tem Postgres local. Sem internet, a venda
   continua nesse banco.
3. **Nuvem:** réplica. Só o computador principal publica. Os outros entregam a
   fila ao principal, com o mesmo id. Id igual com outra criação não substitui
   o cadastro existente.

O detalhe está em [SYNC.md](SYNC.md), [INSTALADOR.md](INSTALADOR.md) e no
[ADR-0008](docs/adr/0008-computador-principal.md). Não é replicação bidirecional
genérica.

## Decisões registradas

A stack já escolhida neste repositório não deve ser desfeita para copiar o
Manual v1.0. Ver `docs/adr/`:

- JWT da API, não Supabase Auth
- tenant = `organization_id`
- RLS só se o Postgres for acessado sem a API
- offline mobile = SQLite
- módulos Nest como camada de aplicação (`SalesService` = dono do pedido)
- SQL em `000N_*.sql` como fonte da verdade das migrations
- na loja instalada, só o computador principal publica na nuvem

Plano de execução: [docs/PLANO.md](docs/PLANO.md).

## Evolução

Microserviços só serão considerados quando métricas demonstrarem necessidade e
um módulo tiver fronteira operacional clara. Candidatos futuros incluem emissão
fiscal, notificações, integrações e processamento analítico — não o núcleo
transacional de pedido e estoque.
