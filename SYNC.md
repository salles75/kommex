# Sincronização

O caixa lê e grava no Postgres local. A nuvem é uma réplica. Sem internet, a venda continua. A fila `sync_outbox` espera e sai quando `SYNC_DATABASE_URL` responde.

## Ligar

No `.env` da API, em todos os computadores da mesma empresa:

- `DATABASE_URL` aponta para o Postgres desta máquina.
- `SYNC_DATABASE_URL` aponta para o Postgres do Supabase, com o papel `kommex_sync`. Não use a service role: ela ignora o RLS.
- `APP_SECRETS_KEY` é a mesma em todas as máquinas. Sem isso, certificado e token não abrem.
- `SYNC_INTERVAL_SECONDS` vale 3 se ficar vazio. Com rede, o worker consulta a nuvem nesse intervalo. Sem rede, a espera dobra até 15 minutos.
- `SYNC_ORGANIZATION_ID` é o id da organização. No segundo computador, ainda sem dados locais, esse id diz qual empresa puxar.

O dono da tabela no banco local ignora o RLS. O papel da nuvem só enxerga a organização da transação (`app.organization_id`).

Papel na nuvem, criado uma vez por quem administra o projeto:

```sql
CREATE ROLE kommex_sync LOGIN PASSWORD 'uma-senha-longa';
GRANT USAGE ON SCHEMA public TO kommex_sync;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO kommex_sync;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO kommex_sync;
```

A API aplica as migrations também na nuvem na primeira subida com `SYNC_DATABASE_URL`.

## O que viaja

Cadastro usa a escrita mais nova (`updated_at`, depois `version`). O lado que perde fica em `sync_conflicts`. A marca de envio é `replica_synced_at`, porque `synced_at` já pertence ao anúncio do marketplace.

Estoque viaja como movimento. O saldo local soma a quantidade. O saldo não é copiado por cima.

Caixa, pagamento, título e auditoria não são reescritos. Se o mesmo id já existe, a tentativa fica no conflito.

Pedido e nota têm contador por instalação. Dois caixas offline não repetem o número. Sem identidade de máquina, o número continua `PV-000001`.

A foto binária do anúncio não entra na fila. O anúncio em si entra.

## Olhar

Em Empresa, o bloco Sincronização mostra online ou offline, quantos itens estão pendentes, a última vez e o último erro.

`GET /api/v1/sync/status` devolve o mesmo dado.

Log da API, em uma linha:

- `sync.ok` quando o ciclo terminou
- `sync.push` com a quantidade enviada
- `sync.pull` com a tabela e a quantidade recebida
- `sync.offline` quando a nuvem não respondeu
- `sync.error` com a mensagem, sem o conteúdo do registro

A espera depois de uma falha dobra a cada tentativa, até 15 minutos. Oito falhas no mesmo item marcam `erro` na fila. Os outros continuam `pendente`.

## Quando algo trava

```sql
SELECT status, count(*) FROM sync_outbox GROUP BY status;
SELECT table_name, record_id, attempts, last_error
FROM sync_outbox
WHERE status <> 'enviado'
ORDER BY created_at
LIMIT 20;
SELECT table_name, reason, created_at FROM sync_conflicts ORDER BY created_at DESC LIMIT 20;
```

O payload da fila contém senha cifrada, certificado e token. Não copie essa consulta para um lugar compartilhado.

A cópia pela rede local fica desligada enquanto `SYNC_DATABASE_URL` existe. Os dois caminhos juntos se atropelam.

Um PC que ficou dias desligado não trava a venda. O worker repete o pull, em segundo plano, até a página da nuvem vir menor que 100 linhas. Caixa e retirada só abrem depois dessa primeira carga. A tela mostra o progresso.

Pedido e nota continuam com contador local por instalação. O relógio não entra no número. Um caixa desligado não recomeça a série de outro PC. Depois de importar um backup, o contador sobe para o maior número já visto neste computador e na nuvem. Não volta para trás.

## Pagamento e estoque

A confirmação do pedido grava, na mesma transação, o marcador `sales_order_settlements`. Na nuvem, o par organização + pedido é único. Um segundo pagamento, de outro computador, é rejeitado. O conflito fica em `sync_conflicts` e aparece em Empresa. O mesmo vale quando um movimento deixaria o saldo negativo: o movimento não entra e o aviso aparece para o admin.

PDV, Caixa e a fila de retirada mostram sincronizando ou offline. Pedido com `replica_synced_at` vazio fica marcado como ainda não visto pelos outros PCs.

## Backup

O backup do modo B é local. Cada PC guarda o próprio Postgres. A tela Backup, para quem escreve a empresa, define:

- ligado ou desligado;
- a cada X horas, um horário diário, e ao fechar;
- a pasta, o segundo destino e quantos arquivos manter;
- o envio para a nuvem, desligado por padrão.

O arquivo sai do `pg_dump` compactado, com nome `kommex_2026-11-30_18-45-10.backup`. Em seguida o `pg_restore --list` confere se o arquivo existe, tem tamanho e abre. A rotação apaga os mais antigos e nunca apaga o único arquivo que restar. Se o PC estava desligado no horário, o backup atrasado roda na abertura, sem travar o caixa.

Fechar a loja, na mesma tela, avisa se há caixa aberto e pede confirmação. Depois tenta a sincronização final e gera o backup. Sem internet, a fila `sync_outbox` fica para a próxima abertura.

Importar é só do proprietário. O arquivo precisa ser um backup do Kommex, com versão do sistema, versão do schema, data, instalação e `organization_id`. Schema mais novo bloqueia. Schema mais antigo entra e as migrations sobem até a versão instalada. A tela mostra a data, a empresa e a contagem das tabelas principais antes da troca. A confirmação é digitar `RESTAURAR`. O sistema grava um backup de segurança antes. Se a importação quebra no meio, esse arquivo volta sozinho.

Durante a troca, este computador fica em manutenção. No fim, a API reconecta o banco e as telas recarregam.

A nuvem fica pausada durante a importação. O padrão depois é mesclar: puxar o que a nuvem tem de mais novo e não empurrar por cima o que for mais antigo. Enviar o local como fonte pede a palavra `ENVIAR`. O que a nuvem tiver a mais entra em `sync_conflicts`, sem apagar em silêncio. Backup de outra instalação pede assumir este computador, com a série sem colisão, ou somente consultar.

## Se o servidor quebrar

Este modo não depende de um PC único. Se um computador morre:

1. Instale o Kommex em outro PC, no modo em que cada computador tem o próprio banco.
2. Entre com a mesma organização e as mesmas chaves do `adesao.txt`.
3. Em Backup, importe o `.backup` mais recente da pasta local, do pen drive ou do segundo destino.
4. Escolha assumir esta instalação e mesclar com a nuvem.
5. Confira em Empresa se a sincronização voltou e se não há conflito de pagamento ou de saldo.

O instalador ainda não pergunta o modo na primeira tela. A instalação atual já sobe o banco local e a réplica. O empacotamento do setup fica para o fim.

