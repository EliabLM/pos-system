# Cómo se prueba la app

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#435, spec #424).
> **Aplica a:** `jest.config.js`, `vitest.config.mts` y `test/` de `pos-system-app`.

La lógica (`*.test.ts`) corre con vitest en Node y las pantallas (`*.test.tsx`) con Jest. La configuración tiene rodeos que parecen sobrar:

- **vitest** reemplaza solo los módulos nativos que el código de sesión alcanza por `@better-auth/expo`, y mete ese paquete en línea para que los reemplazos valgan también para lo que él importa.
- **Jest** compila los `.mjs`, porque Better Auth los publica así, y los paquetes ESM que pnpm deja bajo `node_modules/.pnpm`.
- **Jest** apunta `@pos/api-client` a su `dist`, porque el paquete solo declara la entrada `import` y Jest resuelve con `require`. Hay que compilar los paquetes antes.
