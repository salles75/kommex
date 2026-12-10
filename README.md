# Kommex

Plataforma multiempresa para cadastro, vendas, estoque, caixa e relatórios.
Os instaladores de Windows e de Linux sobem essa mesma aplicação no computador
da empresa. A emissão fiscal legal e o portal B2B continuam fora.

## Stack

- **API:** TypeScript, NestJS, Fastify, Drizzle ORM e PostgreSQL.
- **Web:** Next.js e React.
- **Mobile:** React Native com Expo e SQLite para operação assistida offline.
- **Contratos:** Zod compartilhado entre API, web e mobile.
- **Monorepo:** pnpm workspaces e Turborepo.

## Estrutura

```text
apps/
  api/       API transacional e regras de domínio
  web/       aplicação web e BFF
  admin/     painel do sistema, separado da loja
  mobile/    Android, iOS e tablets
packages/
  contracts/ schemas e tipos compartilhados
tools/
  installer/ instaladores de Windows e Linux
```

## Desenvolvimento local

### Requisitos

- Node.js 22 LTS
- pnpm 10
- Docker com Compose

### Inicialização

```bash
cp .env.example .env
```

Substitua todas as entradas `replace-with-*` e, se quiser criar o primeiro
administrador, preencha em conjunto todas as variáveis `APP_BOOTSTRAP_*`.

```bash
pnpm install
docker compose up --build
```

- Web: `http://localhost:3000`
- API: `http://localhost:8081/api/v1`
- Health: `http://localhost:8081/actuator/health`

Para desenvolvimento fora dos containers:

```bash
docker compose up -d database
pnpm dev
```

## Instaladores

Os instaladores levam a API, o site e um PostgreSQL local para o computador da
empresa. A instalação não pede endereço de Postgres. A única pergunta, na
primeira vez, é se este computador é o principal. Só o principal publica na
nuvem. Os outros gravam no banco local e enviam a fila ao principal, com o
mesmo id. A URI da nuvem entra no pacote a partir de `SYNC_DATABASE_URL`. As
contas nascem no painel `apps/admin`. Se o selo já existe, a reinstalação
atualiza o programa e preserva banco, escolha e URI.

O detalhe, inclusive o que uma edição do `.env` não altera, está em
[INSTALADOR.md](INSTALADOR.md).

Os dois usam as mesmas portas: site `53000`, API `58080` e banco `55432`. O site
aceita outros computadores da rede. A API e o banco escutam só nesta máquina. A
impressão usa o QZ Tray 2.3.0 oficial.

Os arquivos gerados ficam em `tools/installer/output/` e não entram no Git.

### Windows

Para gerar o instalador: Windows x64, Node.js 22, pnpm 10 e Inno Setup 6. O
script baixa o Node, o PostgreSQL 16.10, o WebView2, o Visual C++ e o QZ Tray.

```powershell
powershell -File tools/installer/pack.ps1
```

O resultado é `tools/installer/output/Kommex-Setup.exe`. A instalação pede
administrador, registra o serviço `Kommex` e guarda os dados em
`%ProgramData%\Kommex`. O programa abre numa janela própria. A remoção usa o
desinstalador do Windows e pergunta se os dados da empresa também saem.

### Linux

O pacote é para Ubuntu 24.04 x64 com systemd. A montagem tem de ser feita em
Linux, porque a API e o PostgreSQL desse pacote são nativos. Na máquina de
build, com Docker:

```bash
bash tools/installer/linux/pack.sh --source . --output Kommex-Setup-linux-x64.run
```

No computador da empresa:

```bash
sudo ./Kommex-Setup-linux-x64.run
```

O programa fica em `/usr/local/lib/kommex` e os dados em `/var/lib/kommex`. Os
serviços são `kommex-postgres`, `kommex-api` e `kommex-web`. O site abre no
navegador. Se a máquina já tiver o Kommex em Docker, com
`/opt/kommex/docker-compose.yml`, o instalador para e não altera esse servidor.
A remoção é `sudo /usr/local/lib/kommex/uninstall.sh`, que também pergunta se os
dados saem.

## Supabase

O Supabase é suportado inicialmente como PostgreSQL gerenciado. Configure
`DATABASE_URL` da API com a connection string do pooler e mantenha as operações
de negócio passando pela API.

O frontend não usa `service_role`, não acessa tabelas diretamente e não deve
receber a connection string. Caso PostgREST seja exposto futuramente, RLS deverá
ser adicionada e testada antes da liberação.

## Verificação

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Segurança

- Nunca envie `.env`, dumps ou credenciais ao repositório.
- O segredo JWT precisa ter pelo menos 64 caracteres aleatórios.
- `APP_SECRETS_KEY` cifra segredos de marketplace e também precisa ter pelo menos 64 caracteres. Ela é independente do JWT. Selos antigos no formato `v1` ainda abrem com a chave JWT; gravações novas usam `v2`.
- Rotacione credenciais que já tenham aparecido em versões anteriores do projeto.
- Multi-tenancy é validada no backend; clientes nunca escolhem o tenant por body.
- Estoque e confirmação de venda são operações transacionais e idempotentes.

Consulte [INSTALADOR.md](INSTALADOR.md), [SYNC.md](SYNC.md),
[ARQUITETURA.md](ARQUITETURA.md), [docs/PLANO.md](docs/PLANO.md),
[docs/ROADMAP.md](docs/ROADMAP.md) e [docs/adr/](docs/adr/) antes de ampliar o
domínio.
