# ADR-0007 — Postgres local é a fonte; a nuvem é réplica

Status: accepted. Quem publica na loja instalada está no [ADR-0008](0008-computador-principal.md).

Contexto:
Cada computador da loja precisa vender sem internet e, quando a rede volta, chegar no mesmo cadastro da organização. O ADR-0004 continua valendo para o mobile: SQLite é fila de comando, não uma cópia do Postgres. O que muda é a API instalada no caixa.

Decisão:
A API lê e grava só no Postgres local. Um worker no mesmo processo empurra a fila `sync_outbox` e puxa a réplica por `updated_at`. A conexão da nuvem fica em `SYNC_DATABASE_URL`, só na API. A tela não fala com o Supabase. O tenant continua `organization_id`. RLS fica ligado para papéis que não são donos da tabela; a API local é dona e não é bloqueada. Estoque replica movimento e soma no saldo. Caixa, pagamento e título não são sobrescritos. Pedido e nota contam a sequência por instalação.

Consequências:
Sem `SYNC_DATABASE_URL`, a loja funciona e a fila espera. Com a variável, o snapshot da rede local não roda, para os dois mecanismos não se atropelarem. A foto binária do anúncio não entra na fila.

Aprovado por: arquitetura híbrida da loja
Data: 2026-11-30
