# ADR-0005 — Módulos Nest são a camada de aplicação

Status: accepted

Contexto:
O Manual DT-001 descreve pastas Presentation → Application → Domain → Infrastructure e serviços nomeados OrderService, InventoryService, PricingService, CreditService, FiscalService. O código é um monólito Nest com módulos de feature. InventoryService, PricingService e SalesService já existem. Não há pastas `domain/` / `application/` vazias.

Alternativas:
1. Reorganizar o monorepo em packages DDD agora.
2. Manter módulos Nest; extrair `*.service.ts` / `*.controller.ts` quando o arquivo engordar; nascer CreditService e FiscalService como módulos.
3. Microserviços por domínio.

Decisão:
Módulos Nest + `packages/contracts` são a arquitetura. A regra útil do manual é de **dono da mutação**, não de pastas. `SalesService` cumpre o papel de OrderService. UI não calcula preço, estoque, crédito ou permissão.

Motivos:
O próprio manual (§43) proíbe reescrever módulos sem justificativa. Pastas DDD sem comportamento novo não aumentam integridade.

Consequências:
Melhora: implementação incremental.
Piora: nomes do manual e do código diferem (`SalesService` vs `OrderService`).
Riscos: controller gravar saldo ou status direto — code review deve barrar.

Impacto:
Backend: um módulo dono por invariante. Arquivos gordos (>400 linhas misturando HTTP e regra) devem ser fatiados **ao tocar o domínio**, não num rewrite separado.
Frontend: só apresenta resultado da API.

Aprovado por: realinhamento Kommex × Manual v1.0
Data: 2026-09-09
