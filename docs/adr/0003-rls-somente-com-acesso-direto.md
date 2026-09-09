# ADR-0003 — RLS somente se houver acesso direto ao Postgres

Status: accepted

Contexto:
O Manual e o checklist de go-live pedem RLS revisado. A arquitetura atual não expõe PostgREST. Isolamento é `WHERE organization_id = …`, FKs compostas `*_tenant_fk` e tenant extraído do JWT.

Alternativas:
1. Ligar RLS em todas as tabelas agora, com policies por `organization_id`.
2. Manter isolamento na API até existir cliente do banco sem passar pela Nest.
3. Expor PostgREST no curto prazo.

Decisão:
Sem PostgREST e sem service role no cliente, RLS não é obrigatório. Se qualquer superfície consultar o banco direto, RLS + testes cruzados entram antes do merge.

Motivos:
RLS sem cliente direto não fecha um furo real e complica migrations. A API já é o enforcement point.

Consequências:
Melhora: schema e migrations mais simples.
Piora: go-live do manual marca RLS como pendente até haver acesso direto ou decisão de defesa em profundidade.
Riscos: alguém ligar a API anon do Supabase sem policies.

Impacto:
Segurança: role da API própria; nunca `service_role` no frontend.
Banco: policies só com ADR `proposed` e suíte de isolamento.

Aprovado por: realinhamento Kommex × Manual v1.0
Data: 2026-09-09
