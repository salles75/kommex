# ADR-0002 — Tenant é `organization_id`

Status: accepted

Contexto:
O Manual DT-007 pede `tenant_id` em toda entidade. O schema, FKs compostas e o JWT já usam `organization_id`. Filial é `branch_id`.

Alternativas:
1. Renomear todas as colunas para `tenant_id`.
2. Manter `organization_id` como identificador de tenant.
3. Duplicar as duas colunas.

Decisão:
`organization_id` é o tenant. Não renomear. Em documentação, “tenant” = organização.

Motivos:
Rename cosmética em FKs compostas, índices e queries é risco puro. A regra de isolamento já está no banco e na API.

Consequências:
Melhora: continuidade do núcleo.
Piora: vocabulário do manual e do código diferem; ADRs e regras Cursor deixam isso explícito.
Riscos: alguém criar coluna `tenant_id` em paralelo.

Impacto:
Backend/Frontend/Banco: continuar `organization_id`.
Offline: payload de sync deve carregar organização do usuário autenticado, nunca do cliente.
Segurança: testes cruzados entre organizações continuam obrigatórios.

Aprovado por: realinhamento Kommex × Manual v1.0
Data: 2026-09-09
