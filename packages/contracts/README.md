# @kommex/contracts

Schemas Zod e tipos TypeScript compartilhados entre API, web e mobile. O pacote
não importa NestJS nem APIs de Node.

Os schemas ficam por domínio em `src/` (`auth`, `customers`, `catalog`,
`inventory`, `sales`, …). `src/index.ts` só reexporta.

```ts
import { loginRequestSchema, type LoginRequest } from '@kommex/contracts';
```

Compile com `pnpm --filter @kommex/contracts build`.
