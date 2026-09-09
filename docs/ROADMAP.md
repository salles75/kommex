# Roadmap do produto

Fases alinhadas ao Manual de Engenharia v1.0 §42. Cada fase só avança depois dos testes de isolamento, autorização e integridade da anterior. Detalhe de execução: [PLANO.md](PLANO.md). Decisões de stack: [ADRs](adr/README.md).

| Fase                    | Escopo                                                             | Estado                                                                          |
| ----------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| 0 — Baseline            | ADRs, higiene, regras de engenharia                                | Feita                                                                           |
| 1 — Fundação            | Auth, tenant, usuários, banco, CI                                  | Núcleo pronto; RBAC nomeado, auditoria listável e request_id feitos             |
| 2 — Cadastros           | Clientes, produtos, fornecedores                                   | Núcleo pronto; contratos por domínio; marcas/categorias/contatos só sob demanda |
| 3 — Comercial           | Preço, crédito, pedido, desconto                                   | Núcleo de crédito/desconto feito; cotação e comissão ficam fora                 |
| 4 — Estoque             | Depósitos, endereços, saldos, movimentos, reservas, transferências | Núcleo pronto (WMS-lite)                                                        |
| 5 — Operação            | Picking, conferência, expedição                                    | Não iniciado                                                                    |
| 6 — PDV                 | Caixa, pagamento, offline, cupom                                   | Não iniciado                                                                    |
| 7 — Fiscal / financeiro | Emissão e títulos                                                  | Só importação XML de compra                                                     |
| 8 — B2B / omnichannel   | Portal e canais                                                    | Fora do núcleo                                                                  |
| 9 — Inteligência        | BI, automações, IA                                                 | Fora do núcleo                                                                  |

## Fora do núcleo (permanece fora)

- Clonar a superfície do Salesforce
- Microserviços sem fronteira operacional
- Escrita direta do frontend no banco
- Replicação bidirecional genérica de tabelas
- Emissão fiscal própria sem homologação e especialista tributário
- Reescrever Auth, `organization_id` ou o ledger de estoque
