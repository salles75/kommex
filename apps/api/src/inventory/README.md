# Estoque (WMS-lite)

O saldo só muda via ledger (`inventory_movements`). Sem movimento, não há
alteração de quantidade.

## Endereço

O código de localização segue o padrão `A-01-01` (corredor-módulo-posição).
Cada endereço pertence a um depósito da organização.

## Ocupação

- `SHARED`: mais de um produto pode ocupar o mesmo endereço, até a capacidade.
- `EXCLUSIVE`: só um produto por vez. Outro SKU só entra quando o endereço está
  vazio.

Capacidade (`capacity_quantity`) é o teto do endereço. Putaway sugere um local
com espaço; a API recusa a entrada se o endereço não aceitar o produto.

Não há picking, conferência nem expedição neste módulo. Isso entra na etapa 5
do plano.
