# Las pruebas que pintan un componente de la web ponen `React` en `globalThis`

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#432, spec #424).
> **Aplica a:** las pruebas `*.test.ts` de `pos-system-client/src` que pintan componentes con `tsx`.

El `tsconfig.json` de la web deja el JSX en `preserve`, porque lo compila Next. `tsx`, que corre estas pruebas, lo compila entonces con el modo clásico: cada etiqueta queda como `React.createElement`. Varios componentes no importan `React`, así que la prueba lo pone a la vista con `Object.assign(globalThis, { React })`. Sin esa línea la prueba falla con `ReferenceError`, aunque parezca que no hace nada.

## Consecuencias

- Una prueba nueva que pinte un componente lleva la misma línea.
- La prueba de las tablas vacías (`empty-tables.test.ts`) además vacía el `QueryClient` después de pintar. Sin eso, los temporizadores de las consultas dejan vivo el proceso y la prueba no termina.
