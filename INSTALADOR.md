# Instalador do Kommex

Este arquivo é a referência de como o programa chega no computador da empresa.
A regra de sincronização está em [SYNC.md](SYNC.md) e no [ADR-0008](docs/adr/0008-computador-principal.md).

O instalador não pede endereço de PostgreSQL. O banco local fica escondido.
A nuvem já entra no pacote. A única pergunta, numa instalação nova, é se este
computador é o principal.

## O que a instalação pergunta

Num computador sem Kommex:

- **Este é o computador principal.** Concentra o sistema. Os outros enviam para
  ele o que foi criado, com o mesmo identificador. Só ele publica na nuvem.
- **Este não é o computador principal.** Continua no banco local quando a rede
  cai. Quando o principal volta, envia o que foi feito sem trocar o
  identificador e sem substituir um cadastro diferente.

A instalação não cria a conta da empresa. Conta e organização nascem no painel
`apps/admin` e descem para o programa no primeiro login que a nuvem aceitar.

## O que fica neste computador

| Peça | Onde escuta | Quem alcança |
| --- | --- | --- |
| Site | porta `53000` | esta máquina e a rede local |
| API | `127.0.0.1:58080` | só esta máquina |
| PostgreSQL local | `127.0.0.1:55432`, banco `kommex` | só esta máquina |

O serviço do Windows é `Kommex`. O banco local é o serviço `KommexPostgres`.
Os dados ficam em `%ProgramData%\Kommex`. A senha do banco, o JWT, a chave de
segredos e a URI da nuvem ficam no selo `seal.bin`, protegido nesta máquina.
O código em `runtime` fica só com a conta do sistema.

No desenvolvimento, as portas continuam outras: site `3000`, API `8081`, banco
`5432`. O painel do sistema usa a porta `3001`.

## Computador principal e os outros

O principal é servidor e cliente ao mesmo tempo. A API, o site e o banco local
sobem nele. Ele é o único que abre a nuvem.

O computador que não é principal também sobe API, site e banco local. A venda
não espera a internet nem o principal. A fila `sync_outbox` fica nele. Quando o
principal aparece na rede, o cliente entrega essa fila em
`http://<ip-do-principal>:53000/api/sync/relay/inbox` e busca o que o principal
já consolidou em `/api/sync/relay/feed`. O id criado offline permanece.

Se o principal está desligado, o outro computador segue operando. A fila espera.
Não há publicação direta desse computador na nuvem.

No desenvolvimento, sem `KOMMEX_PRINCIPAL`, um processo com `SYNC_DATABASE_URL`
ainda publica. Isso não é o modo do instalador.

## Sem internet

Sem internet, os dois tipos de computador usam o banco local. Quando a rede
volta:

1. O computador que não é principal envia ao principal o que foi criado ou
   alterado, com o mesmo id.
2. O principal lê, recusa duplicar um registro diferente e publica na nuvem o
   que passou.

O id gerado offline não é substituído por outro.

O mesmo id não significa o mesmo registro. A criação é a mesma só quando
`device_id` e `created_at` coincidem. Os dois vazios também contam como a mesma
criação. Se um dos dois difere, o cadastro que já está fica. O outro payload
vai para `sync_conflicts`, com o motivo
`O mesmo identificador pertence a outro registro. O cadastro existente foi mantido.`
Apagar uma criação diferente também não apaga o registro que já existe.

Uma edição da mesma criação continua valendo a escrita mais nova. Um pedido
alterado em outro computador conserva o `device_id` e o `created_at` originais,
então o principal reconhece o mesmo registro.

Estoque viaja como movimento. O saldo não é copiado por cima. Saldo negativo é
recusado. Caixa, pagamento, título e auditoria não são reescritos.

O número visível do pedido é `PV-` mais os quatro primeiros caracteres do
equipamento e o sequencial daquele equipamento, como `PV-A1B2-000001`. Sem
identidade de máquina, continua `PV-000001`. Códigos de cadastro (`C-`, `S-`,
`P-` e os demais) são outro identificador de tela. A chave que viaja é o UUID.

## Contas

O painel `apps/admin` é separado da loja e do instalador. Só o operador do
sistema entra nele, pela tabela `platform_operators`. Ali nascem as
organizações e os usuários de cada empresa. O proprietário de uma empresa não
é o operador do sistema.

O instalador marca a instalação como já preparada e não grava nome de empresa.
Por isso o administrador do `.env` de desenvolvimento não aparece sozinho no
computador instalado.

No login, a API procura a conta neste computador, depois no principal da rede e
depois na nuvem. Se a nuvem recusa a conexão, a resposta é HTTP 503:
`A nuvem recusou a conexão. A conta não entrou neste computador.`
Senha de usuário errada continua sendo credencial inválida. As duas falhas não
são a mesma coisa.

## Nuvem gravada no pacote

`tools/installer/pack.ps1` lê `SYNC_DATABASE_URL` do `.env` da raiz e grava no
pacote. Se a variável estiver vazia, o empacotamento para. O cliente não digita
essa URI.

Use a URI do session pooler do Supabase: o host termina em
`pooler.supabase.com` e o usuário é `postgres.` seguido do código do projeto.
O host direto `db.<projeto>.supabase.co` muitas vezes não resolve neste
Windows. A senha é a senha atual do banco, não a senha de login da loja.

`DATABASE_URL`, `SYNC_DATABASE_URL` e `PLATFORM_DATABASE_URL` no `.env` de quem
gera o pacote apontam para essa mesma nuvem. No computador instalado, a API da
loja usa o Postgres local. A URI da nuvem entra só como `SYNC_DATABASE_URL`.
O painel do sistema precisa do papel que aplica migrations. O papel
`kommex_sync` enxerga a organização da transação e não serve para o painel.

Alterar o `.env` depois não muda o Kommex que já está instalado. O programa
lê o selo. Um instalador novo, por cima de uma instalação existente, também
preserva a URI que já estava no selo. Trocar a nuvem de um computador já
instalado é uma atualização do selo, não uma edição do `.env`.

## Atualizar um Kommex já instalado

A versão do pacote Windows fica em `1.0.0` até a liberação oficial das atualizações. Esse pacote não entra no canal de atualização automática. O identificador do instalador não muda,
então o setup novo substitui o programa no mesmo lugar.

Se já existem `seal.bin` ou o diretório do banco:

- a pergunta do computador principal não aparece de novo;
- a escolha anterior, o banco local, as senhas do selo e a URI da nuvem ficam;
- antes de copiar os arquivos, o setup para `Kommex`, `KommexPostgres` e
  `Kommex.exe`;
- a tela inicial avisa que é uma atualização e que os dados permanecem.

A remoção continua pelo desinstalador do Windows e pergunta se os dados da
empresa também saem.

## Gerar o pacote Windows

Requisitos: Windows x64, Node.js 22, pnpm 10 e Inno Setup 6. O script baixa o
Node, o PostgreSQL 16.10, o WebView2, o Visual C++ e o QZ Tray 2.3.0.

```powershell
powershell -File tools/installer/pack.ps1
```

O resultado é `tools/installer/output/Kommex-Setup.exe`. Esse arquivo não entra
no Git. A instalação pede administrador. A impressão usa o QZ Tray oficial.

## Linux

O pacote Linux é o `0.1.0`, montado em Ubuntu 24.04 x64:

```bash
bash tools/installer/linux/pack.sh --source . --output Kommex-Setup-linux-x64.run
```

Ele também não pede endereço de Postgres. A URI da nuvem sai do mesmo
`SYNC_DATABASE_URL`. A pergunta é se o computador é o principal. Se
`/var/lib/kommex/seal.json` já existe, a reinstalação não pergunta de novo e
não troca o selo. O texto dessa pergunta ainda descreve o principal como
referência dos números. O programa instalado, com `KOMMEX_PRINCIPAL`, segue a
regra deste arquivo: só o principal publica na nuvem.

O programa fica em `/usr/local/lib/kommex` e os dados em `/var/lib/kommex`.
Se a máquina já tiver o Kommex em Docker, com `/opt/kommex/docker-compose.yml`,
o instalador para e não altera esse servidor.

## O que não fazer

- Não pedir ao cliente o endereço do banco.
- Não colocar `service_role` nem a URI da nuvem no site ou no aplicativo.
- Não tratar o `.env` de desenvolvimento como a configuração do programa já
  instalado.
- Não regravar um id só porque dois computadores criaram registros diferentes.
- Não commitar `.env`, selo, dump ou o `Kommex-Setup.exe`.
