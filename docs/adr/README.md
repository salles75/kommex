# Architecture Decision Records

Decisões que divergem do Manual de Engenharia v1.0, ou que o código já tomou e não devem ser desfeitas sem aprovação.

Formato: contexto, alternativas, decisão, consequências, impacto.

| ID | Título | Status |
|----|--------|--------|
| [0001](0001-identidade-jwt-da-api.md) | Identidade na API (JWT), não Supabase Auth | accepted |
| [0002](0002-tenant-organization-id.md) | Tenant é `organization_id` | accepted |
| [0003](0003-rls-somente-com-acesso-direto.md) | RLS só se houver acesso direto ao Postgres | accepted |
| [0004](0004-offline-sqlite.md) | Offline local é SQLite no mobile | accepted |
| [0005](0005-modulos-nest-como-aplicacao.md) | Módulos Nest são a camada de aplicação | accepted |
| [0006](0006-migrations-sql.md) | Migrations SQL manuais são a fonte da verdade | accepted |
| [0007](0007-sync-postgres-local.md) | Postgres local é a fonte; a nuvem é réplica | accepted |
| [0008](0008-computador-principal.md) | Só o computador principal publica na nuvem | accepted |

Qualquer decisão nova que contradiga o manual ou estes ADRs precisa de um ADR `proposed` antes do código.
