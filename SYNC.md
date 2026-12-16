# Sincronização

Cada computador lê e grava no Postgres local. Sem internet, a venda continua. A nuvem é a réplica publicada pelo computador principal. A instalação está em [INSTALADOR.md](INSTALADOR.md). A decisão está no [ADR-0008](docs/adr/0008-computador-principal.md).

## Quem publica

- Computador principal (`KOMMEX_PRINCIPAL=1`): concentra o sistema e é o único que abre `SYNC_DATABASE_URL`.
- Outro computador (`KOMMEX_PRINCIPAL=0`): não abre a nuvem. A fila fica local e segue para o principal pela rede, com o mesmo id.
- Desenvolvimento, sem essa variável: se `SYNC_DATABASE_URL` existir, este processo publica. Isso fica fora do instalador.

Com o principal desligado, o outro computador continua vendendo. A fila espera.

## Ligar

No `.env` de desenvolvimento:

- `DATABASE_URL` aponta para o Postgres desta máquina. No Docker, o Compose usa o Postgres local do projeto, não a URI da nuvem.
- `SYNC_DATABASE_URL` aponta para o Postgres do Supabase. O papel da réplica é `kommex_sync`. A service role ignora o RLS e não entra no cliente.
- `APP_SECRETS_KEY` é a mesma em todas as máquinas. Sem isso, certificado, token e o encaminhamento entre computadores não abrem.
- `SYNC_INTERVAL_SECONDS` vale 3 se ficar vazio. Com rede, o worker consulta a nuvem nesse intervalo. Sem rede, a espera dobra até 15 minutos.
- `SYNC_ORGANIZATION_ID` restringe o pull quando está preenchido.

No programa instalado, a API lê o selo. Mudar o `.env` ou gerar outro instalador por cima não troca a URI já gravada.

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

Cadastro usa a escrita mais nova (`updated_at`, depois `version`) só quando a criação é a mesma. A criação é `device_id` e `created_at`. Os dois vazios também contam como a mesma criação. Se um dos dois difere, o id coincidiu por acaso: o registro que já está fica, o id não muda e `sync_conflicts` recebe o motivo de registro diferente. Apagar uma criação diferente também não apaga o outro cadastro. O lado que perde uma edição da mesma criação fica em `sync_conflicts`. A marca de envio é `replica_synced_at`, porque `synced_at` já pertence ao anúncio do marketplace.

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

A cópia por snapshot da rede local fica desligada quando `SYNC_DATABASE_URL` existe ou quando o computador não é o principal. O outro computador entrega a fila em `http://<ip-do-principal>:53000/api/sync/relay/inbox` e busca o consolidado em `/api/sync/relay/feed`. A assinatura é HMAC SHA-256 de `carimbo.corpo`, com `APP_SECRETS_KEY`. O carimbo tem de 10 a 16 dígitos e vale 120 segundos. O principal grava com o id original e só então publica na nuvem. Linha de organização ainda desconhecida permanece pendente.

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

## Se o principal parar

A publicação na nuvem depende do principal. Os outros computadores seguem no banco local e guardam a fila até ele responder.

Se o computador principal for substituído:

1. Instale o Kommex no novo computador como principal.
2. Entre com a mesma organização. As chaves de JWT e de segredos precisam ser as do pacote, para o encaminhamento e os segredos abrirem.
3. Em Backup, importe o `.backup` mais recente da pasta local, do pen drive ou do segundo destino.
4. Escolha assumir esta instalação e mesclar com a nuvem.
5. Confira em Empresa se a sincronização voltou e se não há conflito de pagamento, de saldo ou de registro diferente.

A instalação já sobe o banco local. A pergunta do principal só aparece quando ainda não há selo. O pacote Windows fica em `1.0.0` até a liberação oficial das atualizações, descrito em [INSTALADOR.md](INSTALADOR.md).

