# ADR-0006 — Migrations SQL manuais são a fonte da verdade

Status: accepted

Contexto:
O runner em `DatabaseService` aplica `*.sql` ordenados e grava checksum em `app_schema_migrations`. O journal do drizzle-kit (`migrations/meta/_journal.json`) está vazio. `schema.ts` é o modelo Drizzle para queries, não o histórico.

Alternativas:
1. Passar a gerar SQL só via `drizzle-kit generate` e popular o journal.
2. Continuar SQL versionado à mão; `schema.ts` acompanha; journal vazio é esperado.
3. Manter os dois fluxos em paralelo.

Decisão:
SQL em `apps/api/src/database/migrations/000N_*.sql` é a fonte da verdade. Toda mudança estrutural é um arquivo novo. Nunca editar migration já aplicada. `drizzle-kit generate` não é o fluxo padrão.

Motivos:
O runner custom já está em produção local/CI. Dois históricos divergentes (journal vazio + SQL real) confundem.

Consequências:
Melhora: um mecanismo de apply.
Piora: schema.ts pode atrasar se alguém esquecer de atualizá-lo junto da SQL.
Riscos: `migration:generate` criar SQL paralelo. Não usar no fluxo normal.

Impacto:
Banco: próximo arquivo é `0007_*.sql`.
Testes: Testcontainers aplica o mesmo runner.

Aprovado por: realinhamento Kommex × Manual v1.0
Data: 2026-09-09
