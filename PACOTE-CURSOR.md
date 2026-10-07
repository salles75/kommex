# Pacote para abrir o Kommex em outra máquina

Este arquivo registra como o projeto foi empacotado em 5 de outubro de 2026 para continuar a edição no Cursor em outro computador.

## O que foi analisado

A pasta local tinha cerca de **5,1 GB**. A maior parte não é código:

| Item | Tamanho aproximado | No zip |
| --- | --- | --- |
| `node_modules/` | 3,4 GB | não |
| `.pnpm-store/` | 1,2 GB | não |
| `apps/web/.next/` | 513 MB | não |
| `apps/mobile/dist/` | 18 MB | não |
| código, docs, lockfile e configs | alguns MB | sim |
| `.git` (histórico) | cerca de 3 MB úteis | sim |

O histórico Git entra no pacote. O cache local do Cursor em `.git/cursor` fica de fora.

## O que entra

- Código de `apps/` (API, web e mobile) e `packages/contracts`
- `pnpm-lock.yaml`, `package.json`, `pnpm-workspace.yaml` e configs de build (`turbo.json`, TypeScript, Docker, CI)
- Documentação (`README.md`, `ARQUITETURA.md`, `docs/`)
- Regras do projeto em `.cursor/rules/`
- Arquivos `.env.example` (modelos, sem senha real)

## O que fica de fora

- Dependências instaladas e cache: `node_modules/`, `.pnpm-store/`, `.next/`, `dist/`, `.expo/`, `coverage/`, `.turbo/`, `*.tsbuildinfo`
- Segredos locais: `.env` da raiz e `apps/web/.env.local`
- Lixo de sistema: `.DS_Store`, logs, dumps e dados do Postgres

As senhas e o JWT desta máquina **não** viajam no zip. Na outra máquina, copie o exemplo e preencha de novo.

## Como abrir na outra máquina

Requisitos: Node.js 22, pnpm 10 e Docker com Compose.

```bash
unzip Kommex-cursor-2026-10-05.zip
cd Kommex
cp .env.example .env
```

Substitua os valores `replace-with-*` em `.env`. Se for criar o primeiro administrador, preencha juntas as variáveis `APP_BOOTSTRAP_*`.

```bash
pnpm install
docker compose up -d database
pnpm dev
```

- Web: `http://localhost:3000`
- API: `http://localhost:8081/api/v1`

Abra a pasta `Kommex` no Cursor. O arquivo `pnpm-lock.yaml` fixa as mesmas versões de dependência desta máquina.
