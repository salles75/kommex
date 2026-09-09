# Kommex Mobile

Aplicativo Expo/React Native para vendedores e operação assistida de PDV em
Android, iOS e tablets. A interface está em pt-BR e acompanha o tema do sistema,
com opção manual de tema no Dashboard.

## Requisitos e ambiente

- Node.js e pnpm nas versões definidas na raiz do monorepo.
- API Kommex acessível pelo dispositivo.
- `EXPO_PUBLIC_API_URL` com a origem da API, sem `/api/v1`.

```bash
cp apps/mobile/.env.example apps/mobile/.env
pnpm --filter @kommex/mobile dev
```

Exemplos de origem:

- simulador iOS: `http://localhost:8081`;
- emulador Android: normalmente `http://10.0.2.2:8081`;
- aparelho físico: use o IP da máquina na rede local e permita o acesso no
  firewall.

Não armazene credenciais ou tokens em arquivos `.env`. A variável pública
contém somente a origem da API.

## Expo Go e development build

As dependências utilizadas estão disponíveis no SDK Expo atual. Para iteração
rápida, inicie com Expo Go:

```bash
pnpm --filter @kommex/mobile start
```

Para validar o comportamento nativo final (SecureStore, SQLite, permissões,
identificador do app e futuras extensões nativas), prefira um development
build:

```bash
pnpm --filter @kommex/mobile exec expo run:ios
pnpm --filter @kommex/mobile exec expo run:android
```

Esses comandos geram diretórios nativos locais. Para builds distribuíveis,
configure o projeto EAS da organização antes de executar `eas build`.

## Sessão e API

- Login: `POST /api/v1/auth/login`.
- O access token é salvo pelo `expo-secure-store`, restaurado enquanto estiver
  válido e removido no logout ou em resposta HTTP 401.
- Todas as requisições autenticadas usam `Authorization: Bearer`, timeout de
  12 segundos e erros RFC Problem Details tipados por
  `@kommex/contracts`.
- As telas não contêm dados operacionais de demonstração.

## Offline e sincronização

O SQLite usa migrations por `PRAGMA user_version`. O cache local é isolado por
organização e versionado para clientes, produtos, estoque e vendas.

`pending_commands` mantém, entre outros campos, `idempotency_key`, `status`,
`attempts` e `created_at`. O sincronizador é acionado pelo NetInfo quando há
conectividade. Para vendas, ele recria o pedido de forma idempotente e solicita
a confirmação ao servidor. Comandos aceitos são removidos; falhas transitórias
permanecem para nova tentativa; respostas 4xx que exigem intervenção ficam
como `conflict`.

Limites deliberados:

- cache é uma cópia para consulta e não é fonte de verdade;
- vendas e movimentações de estoque só produzem efeito após confirmação do
  servidor;
- uma venda enfileirada é exibida como pendente, nunca como confirmada;
- clientes podem ser consultados pelo cache, mas novos cadastros exigem rede
  porque o contrato atual da API ainda não oferece idempotência nesse comando;
- não existe resolução multi-master no dispositivo;
- conflitos permanecem explícitos no banco para revisão; não há sobrescrita
  automática;
- o primeiro uso exige conexão, pois ainda não existe cache nem sessão válida;
- o token não é renovado silenciosamente porque o contrato atual não fornece
  refresh token.

Antes de produção, a API deve oferecer uma tela/endpoint de inspeção e
reprocessamento dos conflitos, além de uma política acordada para expiração e
refresh da sessão.

## Qualidade

```bash
pnpm --filter @kommex/contracts build
pnpm --filter @kommex/mobile typecheck
pnpm --filter @kommex/mobile lint
pnpm --filter @kommex/mobile test
```

Valide também em Android, iOS e tablet: login/restauração/logout, tema
claro/escuro, rotação, cache sem rede, reconexão, duplicidade idempotente e
respostas 400/401/409/422/500 da API.
