# Plano de implementação

Este documento é o plano de engenharia. O [roadmap de produto](ROADMAP.md) resume o estado por fase. Os [ADRs](adr/README.md) travam a stack. O Manual v1.0 em `docs/manual/` é o contrato de domínio; onde o código já divergiu de forma consciente, o ADR vence.

A loja instalada, em dezembro de 2026, segue o [ADR-0008](adr/0008-computador-principal.md) e o [instalador](../INSTALADOR.md): Postgres local em todo computador, publicação na nuvem só pelo principal, id preservado e instalação sem pedir endereço de banco. As etapas abaixo registram como o núcleo foi construído. Não descrevem o wizard antigo.

Princípio de execução: **entregar invariantes, não telas**. Cada etapa só avança com testes do módulo anterior em verde. Refatorar ao tocar o arquivo — não abrir um “epic de cleanup” separado. Código morto sai na etapa em que for encontrado.

## Estado de partida (setembro 2026)

Já existe e permanece:

- Monorepo pnpm + turbo: `apps/api`, `apps/web`, `apps/mobile`, `packages/contracts`
- Auth JWT, `organization_id`, papéis OWNER / ADMIN / MEMBER
- Clientes, produtos (SKU = código), fornecedores, listas de preço
- Vendas `DRAFT → CONFIRMED | CANCELED` com reserva e baixa atômica
- Compras `DRAFT → APPROVED → RECEIVED` e importação de NF-e XML (entrada)
- Devoluções de venda e compra
- Estoque: ledger, depósitos, endereços, ocupação, putaway, transferências, mínimo automático
- Mobile: SQLite + fila só para venda
- CI: lint, typecheck, test, build

Crédito e desconto já passam por `CreditService` na criação e na confirmação da venda. Cliente `BLOCKED` é recusado. Desconto acima do teto exige permissão e auditoria. O documento fiscal sai do módulo `fiscal/`; a tela não calcula imposto. O balcão emite a nota sem valor fiscal e reserva o estoque; o caixa, com turno aberto, confirma o pagamento e só então emite a NFC-e. A compra dá entrada com a nota do fornecedor e, depois do recebimento, gera a NF-e de entrada da empresa (`PURCHASE_ENTRY`).

Não reescrever: Auth, rename para `tenant_id`, pastas DDD, emissão SEFAZ, portal B2B.

## Como trabalhar cada etapa

1. Ler o módulo, dependências, contratos e testes.
2. Mudança mínima coerente com o dono do domínio.
3. Se o arquivo misturar HTTP e regra e for ser alterado, fatiar (`*.controller.ts`, `*.service.ts`, `*.module.ts`) no mesmo PR.
4. Migration nova se o schema mudar (`000N_*.sql` + `schema.ts`). Nunca editar SQL já aplicado.
5. Testes da invariante (incluindo concorrência quando estoque ou crédito).
6. Typecheck, lint, testes do pacote. Web: exercitar o fluxo na UI.
7. Remover símbolo, rota ou dependência que a mudança tornar mortos.
8. Entrega: resumo, arquivos, migration, testes, riscos, pendências.

Dúvida de regra de negócio: não inventar. Registrar no PR e parar.

## Etapa 0 — Baseline e higiene

**Objetivo.** Travar arquitetura e deixar o repo alinhado ao que realmente roda.

**Escopo**

- ADRs 0001–0006, este plano, roadmap nas 9 fases do manual
- Regras Cursor (dono da mutação, `organization_id`, SQL manual)
- Remover dependência direta `dockerode` (`@testcontainers/postgresql` ainda pode puxá-la)
- Ignorar `**/dist/`; não versionar build
- Remover `.dockerignore` por app (o Compose usa `context: .`)
- Corrigir matcher do `apps/web/proxy.ts` (rotas autenticadas faltando)
- Alinhar `apps/api/.env.example` com JWT ≥ 64
- Manual `.docx` em `docs/manual/`

**Fora.** CreditService, PDV, picking.

**Refatoração.** Nenhuma de domínio. Só lixo e docs.

**Saída.** Docs no repositório; matcher cobrindo a retaguarda; nenhuma dependência órfã direta nesta etapa.

**Estado.** Feita nesta rodada.

## Etapa 1 — Comercial crítico (crédito e desconto)

**Objetivo.** Nenhuma venda confirma sem decisão de crédito. Desconto acima do limite não passa sem autorização auditada.

**Dependência.** Etapa 0.

**Por que agora.** O manual coloca comercial (fase 3) antes de WMS operação e PDV. O estoque já está à frente; crédito é o invariante que falta.

**Refatoração obrigatória ao tocar**

- Fatiar `apps/api/src/sales/sales.module.ts` em `sales.service.ts`, `sales.controller.ts`, `sales.module.ts`
- `CreditService` em `apps/api/src/credit/` — único lugar que aprova/bloqueia
- Venda não lê `credit_limit` direto para decidir; chama o serviço

**Modelo mínimo (sem financeiro ainda)**

```
disponível = limite
             − soma dos totais de pedidos com paymentMode CREDIT
               em CONFIRMED, RESERVED, PICKING ou SHIPPED
```

Rascunho não consome limite. A decisão acontece na confirmação, com lock do cliente. Crédito explícito (adiantamento) ainda não entra na conta.

- Cliente `BLOCKED` ou `INACTIVE`: recusar create e confirm (`CREDIT_BLOCKED` / `CUSTOMER_BLOCKED`)
- `credit_limit` nulo: sem teto (só status)
- Confirmação e criação na mesma transação que a reserva; lock do cliente + lock de saldo
- MEMBER não confirma desconto acima do máximo da lista/produto; OWNER/ADMIN pode, com `audit_events`
- Sem tabela de contas a receber nesta etapa

**API.** Manter recursos atuais. Erros estáveis: `CREDIT_BLOCKED`, `CUSTOMER_BLOCKED`, `DISCOUNT_UNAUTHORIZED`. Sem `PATCH` de `status`.

**UI.** Na venda, mostrar o motivo do 409. Não calcular disponível no cliente.

**Testes obrigatórios**

- Confirm idempotente (já existe — não regressar)
- Última unidade de estoque (já existe — não regressar)
- Confirm com cliente BLOCKED → 409
- Dois confirms concorrentes que estouram o limite → só um passa
- MEMBER com desconto acima do teto → 403; ADMIN com auditoria

**Fora.** Cotação, comissão, parcelas, máquina `picking/shipped`.

**Saída.** CreditService no caminho de create/confirm; testes de BLOCKED, limite concorrente e desconto autorizado verdes; `sales.module.ts` gordo eliminado.

**Estado.** Feita.

## Etapa 2 — Contratos e cadastros sob demanda

**Objetivo.** Um contrato Zod por domínio, consumido por API, web e mobile. Cadastros extras só se o uso exigir.

**Refatoração.** Quebrar `packages/contracts/src/index.ts`. Web deixa de duplicar view-types onde o contrato já basta. Mobile usa os schemas de resposta em vez de Zod local paralelo (`apps/mobile/src/api/resources.ts`). Remover exports mortos no mesmo PR em que o consumidor passar a importar o pacote.

**Cadastros.** `brand` e `category` como `varchar` no produto são suficientes. Não criar tabelas `brands` / `categories` até listagem e filtro exigirem identidade. Contatos como entidade (`customers.contact_name` → tabela `contacts`) entram quando a força de vendas precisar de vários por cliente — não bloqueia o núcleo.

**Saída.** Contracts por domínio; mobile sem schema duplicado das entidades que já consome; nenhum export morto introduzido.

**Estado.** Feita.

## Etapa 3 — Fundação operacional (RBAC, auditoria, request_id)

**Objetivo.** Permissão por operação, auditoria consultável, rastreio de request.

**RBAC.** Papéis atuais permanecem. Acrescentar permissões granulares (ajuste de estoque, receber compra, cancelar pedido, override de desconto, importar NF-e). MEMBER deixa de ser “quase tudo menos campo privilegiado”.

**Auditoria.** API de leitura de `audit_events` (paginada, filtro por entidade). Não é tela de BI.

**Observabilidade.** `request_id` em resposta de erro e logs da API. Sem APM nesta etapa.

**Refatoração.** `assertPrivilegedFieldChanges` evolui para checagem de permissão nomeada. Não espalhar `if (role === 'ADMIN')` novo.

**Saída.** Pelo menos as operações críticas da Etapa 1 e do estoque passam a permissão nomeada; auditoria listável; testes de 403 para MEMBER em ajuste de estoque.

**Estado.** Feita.

## Etapa 4 — Consolidar estoque (já implementado)

**Objetivo.** Tratar o WMS-lite como estável. Não adicionar picking.

**Escopo.** Teste de regressão de ocupação EXCLUSIVE/capacidade; documentar no README de estoque o endereço `A-01-01` e modos SHARED/EXCLUSIVE. Fatiar `inventory.locations.ts` / `purchases.service.ts` somente se forem alterados.

**Fora.** `picking_tasks`, `shipments`, bipagem.

**Saída.** Nenhuma feature nova. Suite de estoque verde. Código morto de putaway/ocupação removido se aparecer.

**Estado.** Feita (ocupação já coberta; endereço `A-01-01` e SHARED/EXCLUSIVE documentados).

## Etapa 5 — Operação WMS

**Objetivo.** Pedido reservado → tarefa de picking → conferência → expedição.

**Dependência.** Etapas 1 e 4. Sem crédito confiável, picking sobre pedido inválido.

**Entregas.** Tabelas `picking_tasks` (e itens), transições só via serviço de WMS. Bipagem valida SKU/EAN e quantidade. `SalesService` ganha estados `RESERVED` / `PICKING` só nesta etapa — não antes. Expedição gera `shipments`.

**Refatoração.** Inventário continua o único escritor de movimento. WMS pede reserva/consumo ao InventoryService; não atualiza `stock_balances` direto.

**Saída.** Ciclo confirmado → separado → expedido em homologação interna, com testes de divergência de conferência.

**Estado.** Núcleo já está no código e na suíte de integração. Não reabrir a etapa como se o WMS não existisse.

## Etapa 6 — PDV

**Objetivo.** Caixa, carrinho, pagamento, recuperação após crash, fila idempotente.

**Dependência.** Etapa 1 (crédito e preço). Fiscal do cupom é adapter, não regra na tela.

**Escopo.** Turno, sangria/suprimento, cancelamento, reimpressão. Offline do PDV com política explícita: estoque e fiscal pendentes até o servidor.

**Fora.** Emissão NFC-e própria. TEF: descoberta e adapter, homologação à parte.

**Saída.** Cenários do manual §33 de PDV (recuperar app, reenvio sem duplicar). Web admin não vira PDV improvisado.

**Estado.** Caixa, pagamento de balcão e a tela web já existem. Offline de PDV e TEF continuam nesta etapa.

## Etapa 7 — Fiscal e financeiro

**Objetivo.** Bounded contexts separados. Pedido não “é” a nota nem o título.

**Fiscal.** `FiscalService` + adapter. Máquina `draft → validated → queued → submitted → authorized|rejected`. Importação XML de compra já existe e permanece no módulo de compras até o adapter unificar leitura. Emissão NF-e/NFC-e só com provedor e responsável tributário.

**Financeiro.** Parcelas e títulos a partir do pedido; origem, vencimento, pagamento, estorno. Não usar float.

**Saída.** Nota rejeitada não marca pedido faturado. Autorizada atualiza só o estado fiscal. Títulos reconciláveis.

**Estado.** Importação de XML, snapshot fiscal, sandbox de homologação e títulos já existem. Emissão legal continua dependente de provedor e responsável tributário.

## Etapa 8 — B2B e omnichannel

Portal, e-commerce, canais. Cada canal consome os mesmos serviços (preço, crédito, estoque). Sem regra paralela no frontend do canal.

## Etapa 9 — Inteligência

BI, automações, IA. Somente sobre trilha de auditoria e dados já consistentes. Cache nunca é fonte de verdade de estoque, crédito, fiscal ou financeiro.

---

## Refatorações transversais (quando o arquivo for tocado)

| Alvo                                   | Problema                      | Forma correta                                     |
| -------------------------------------- | ----------------------------- | ------------------------------------------------- |
| `sales.module.ts`, `returns.module.ts` | HTTP + regra no mesmo arquivo | Split no PR da feature                            |
| `packages/contracts/src/index.ts`      | Um arquivo, exports mortos    | Split por domínio na Etapa 2                      |
| `apps/web/lib/api.ts` + `lib/types.ts` | Tipos paralelos aos contratos | Consumir `@kommex/contracts`                      |
| Drizzle `meta/_journal.json` vazio     | Dois mundos de migration      | ADR-0006; não popular journal “para ficar bonito” |
| `.gitignore` Java/Gradle               | Sobra da stack antiga         | Removido na Etapa 0                               |

Não criar epic “refatorar o monorepo”.

## Código que não deve voltar

- Protótipo Express / Spring / HTML paralelo (já ausente; não reintroduzir)
- `service_role` no cliente
- `UPDATE` livre de status de pedido
- Ajuste de saldo sem movimento
- `float` para dinheiro
- Segunda fonte de verdade de preço ou crédito na UI

## Critério de done de qualquer PR de domínio

- TypeScript e lint limpos no pacote
- Teste da invariante (não só do happy path)
- Migration versionada se o schema mudou
- Permissão verificada
- Auditoria se preço, desconto, crédito, estoque ou pedido
- Sem teste apagado para passar o build
- UI: loading / vazio / erro no fluxo alterado
