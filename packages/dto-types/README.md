# @pos/dto-types

Tipos públicos de la API y el contrato OpenAPI 3.1 (`@pos/dto-types/openapi.json`).

`openapi.json` y `src/index.ts` **se generan** desde los esquemas Zod de las rutas de `pos-system-server`
y se commitean. No se editan a mano:

```bash
pnpm --filter @pos/server contract:generate
pnpm --filter @pos/dto-types build
```

La CI falla si no están al día. Cada esquema con nombre del contrato es un tipo exportado (`Me`, `Problem`,
`PageInfo`…), además de `paths`, `components` y `operations`.
