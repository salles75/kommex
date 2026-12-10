# ADR-0004 — Offline local é SQLite no mobile

Status: accepted

Contexto:
O Manual cita IndexedDB como banco local. O app Expo já persiste cache e `pending_commands` em SQLite, com chave de idempotência. A regra DT-004 (persistência local, não cache disfarçado) é a que importa.

Alternativas:
1. Trocar mobile para IndexedDB (inadequado no React Native).
2. Manter SQLite no mobile; IndexedDB só se o PDV web precisar de fila no navegador.
3. Replicar o Postgres inteiro no dispositivo.

Decisão:
Mobile = SQLite + fila. Web admin permanece online. PDV web, quando existir, decide IndexedDB vs API local por ADR próprio. Não há replicação bidirecional genérica.

Motivos:
O código já cumpre a intenção. IndexedDB no documento é detalhe de plataforma web, não invariante de domínio.

Consequências:
Melhora: um modelo de fila já existente.
A loja instalada opera offline no Postgres local, no [ADR-0008](0008-computador-principal.md). O navegador sozinho continua sem fila. O mobile continua em SQLite.
Riscos: tratar cache de leitura como confirmação de estoque — proibido.

Aprovado por: realinhamento Kommex × Manual v1.0
Data: 2026-09-09
