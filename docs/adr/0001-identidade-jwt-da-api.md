# ADR-0001 — Identidade: JWT da API, não Supabase Auth

Status: accepted

Contexto:
O Manual DT-006 pede Supabase Auth + RBAC + RLS. O monorepo já autentica com `jose` + argon2, cookie HttpOnly no BFF web e Bearer no mobile. Trocar o provedor agora reabre sessão, tenancy e testes sem ganho operacional.

Alternativas:
1. Migrar para Supabase Auth imediatamente.
2. Manter identidade na API; avaliar Auth gerenciado só se surgir SSO/magic link.
3. Expor PostgREST com Auth do Supabase e enfraquecer a API.

Decisão:
Identidade e autorização crítica ficam na API Nest. O frontend nunca recebe `service_role`.

Motivos:
O backend já é a autoridade. Sessão e tenant saem do JWT (`org`, `role`), não do body. Migrar Auth sem produto (SSO) é rewrite.

Consequências:
Melhora: um único ponto de login e de autorização.
Piora: não herdamos recovery/OAuth do Supabase de graça.
Riscos: precisamos manter hash de senha, rotação de JWT e bootstrap admin.

Impacto:
Backend: `identity` permanece dono do login.
Frontend: BFF continua proxy; mobile usa cofre do SO.
Banco: tabela `users` + `organization_memberships`.
Offline: token no SecureStore; fila não autentica sozinha.
Fiscal: nenhum.
Segurança: secrets só em ambiente; JWT ≥ 64 caracteres.

Aprovado por: realinhamento Kommex × Manual v1.0
Data: 2026-09-09
