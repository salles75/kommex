# ADR-0008 — Só o computador principal publica na nuvem

Status: accepted

Contexto:
O ADR-0007 fixa o Postgres local como fonte e a nuvem como réplica. Na loja
instalada isso passou a ter um dono. Vários caixas sem internet criam pedidos,
clientes e movimentos. Dois registros diferentes podem nascer com o mesmo id.
Publicar os dois direto na nuvem, ou deixar o mais novo substituir o mais
velho, mistura cadastros que não são o mesmo.

Decisão:
O computador principal concentra a API da loja na rede e é o único que abre
`SYNC_DATABASE_URL`. Os outros computadores gravam no Postgres local e entregam
a fila ao principal, com o mesmo id. O principal publica na nuvem o que aceitou.

A criação é a mesma só quando `device_id` e `created_at` coincidem. Id igual
com criação diferente não substitui o registro existente, não troca o id e não
apaga o outro cadastro. A edição da mesma criação segue a escrita mais nova.
Estoque continua movimento. Caixa, pagamento, título e auditoria continuam
imutáveis.

O instalador pergunta só se este computador é o principal. Não pede endereço
de Postgres. A URI da nuvem entra no pacote. Numa instalação que já tem selo,
a atualização preserva banco, escolha e URI.

Consequências:
Sem o principal na rede, o outro computador vende e a fila espera. Sem
internet, o principal também vende e publica quando a nuvem voltar. O snapshot
antigo da rede local não corre junto com esse encaminhamento. O desenvolvimento
sem `KOMMEX_PRINCIPAL` ainda publica se `SYNC_DATABASE_URL` existir.

Aprovado por: operação da loja instalada
Data: 2026-12-10
