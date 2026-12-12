# Código sin comentarios

- **Objetivo:** explicar la regla de lint que prohíbe los comentarios y cómo se baja su base.
- **Fecha:** 2026-12-12 (#425, spec #424).
- **Estado:** vigente.

## La regla

El código TypeScript y JavaScript va sin comentarios: código, pruebas, scripts y
configuración. `pos/no-comments` (`scripts/lint/no-comments.mjs`) los rechaza en el
`lint` de todos los paquetes. Si el lint rechaza el tuyo:

| Qué dice el comentario | Qué hacer |
| --- | --- |
| Una decisión que no se deduce del código | Escríbela en un ADR, en `docs/adr/` |
| La excusa de algo a medias | Abre un issue |
| Lo demás | Bórralo |

Pasan solo las directivas que lee una herramienta: `eslint-disable` (y sus variantes)
con el nombre de la regla, `eslint-enable`, `@ts-expect-error`, `/// <reference>`,
`@type` en archivos JavaScript, `#__PURE__` y la primera línea `#!`.

Queda fuera el código generado: `@pos/dto-types` y `packages/core/src/generated/`. La
regla no mira SQL, Prisma, YAML, CSS, Dockerfile ni shell.

## La base solo baja

Los comentarios que ya estaban se cuentan por archivo en `eslint-suppressions.json`.
Hay uno en `pos-system-client`, `pos-system-server`, `pos-system-app` y `packages/core`,
y otro en la raíz para `scripts/`, `@pos/api-client` y `@pos/design-tokens`.

```bash
pnpm lint:comments:prune   # baja las bases después de borrar comentarios
pnpm lint:comments         # la misma comprobación del CI, frente a origin/main
pnpm lint                  # lint de scripts/, api-client y design-tokens
pnpm test:lint             # pruebas de la regla y de la comprobación
```

El CI falla si:

- un archivo tiene más o menos comentarios de los que dice su base;
- el total de las bases sube frente a `main`;
- aparece un `eslint-disable` sin nombre de regla, o uno que nombra `pos/no-comments`.

`pnpm lint:comments` cuenta por su cuenta, sin leer la configuración de cada paquete ni
las directivas de los archivos. Por eso también falla si un paquete apaga la regla.

## Casos frecuentes

- **Conflicto en una base al traer `main`:** quédate con la versión de `main` y corre
  `pnpm lint:comments:prune`. No la resuelvas a mano.
- **Mover o renombrar un archivo con comentarios:** lo mejor es borrarlos. Si no toca en
  ese PR, corre `pnpm lint:comments:prune` y luego, en el paquete,
  `pnpm exec eslint . --suppress-rule pos/no-comments`. El total no puede subir.
