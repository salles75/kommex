# Roadmap do produto

Fases alinhadas ao Manual de Engenharia v1.0 §42. Cada fase só avança depois dos testes de isolamento, autorização e integridade da anterior. Detalhe de execução: [PLANO.md](PLANO.md). Decisões de stack: [ADRs](adr/README.md).

| Fase                    | Escopo                                                             | Estado                                                                                          |
| ----------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| 0 — Baseline            | ADRs, higiene, regras de engenharia                                | Feita                                                                                           |
| 1 — Fundação            | Auth, tenant, usuários, banco, CI                                  | Núcleo pronto; RBAC nomeado, auditoria listável e request_id feitos                            |
| 2 — Cadastros           | Clientes, produtos, fornecedores                                   | Núcleo pronto; contratos por domínio; marcas/categorias/contatos só sob demanda                |
| 3 — Comercial           | Preço, crédito, pedido, desconto                                   | Núcleo de crédito/desconto feito; cotação e comissão ficam fora                                |
| 4 — Estoque             | Depósitos, endereços, saldos, movimentos, reservas, transferências | Núcleo pronto (WMS-lite)                                                                       |
| 5 — Operação            | Picking, conferência, expedição                                    | Núcleo no código e na suíte de integração; operação de loja real ainda sem hardware dedicado   |
| 6 — PDV                 | Caixa, pagamento, offline, cupom                                   | Caixa e pagamento no código; a loja instalada vende no Postgres local sem internet; TEF continua fora |
| 7 — Fiscal / financeiro | Emissão e títulos                                                  | XML de compra, snapshot e sandbox de homologação, títulos; emissão legal continua fora         |
| 8 — B2B / omnichannel   | Portal e canais                                                    | Conectores Mercado Livre e Shopee com outbox de estoque; portal B2B continua fora              |
| 9 — Inteligência        | BI, automações, IA                                                 | Relatórios operacionais; BI e IA continuam fora                                                 |

## Fora do núcleo (permanece fora)

- Clonar a superfície do Salesforce
- Microserviços sem fronteira operacional
- Escrita direta do frontend no banco
- Replicação bidirecional genérica de tabelas
- Emissão fiscal própria sem homologação e especialista tributário
- Reescrever Auth, `organization_id` ou o ledger de estoque
