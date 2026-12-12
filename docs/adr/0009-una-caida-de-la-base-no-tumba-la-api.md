# Una caída de la base de datos no tumba la API

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada desde la Fase 1; escrita aquí en la limpieza de comentarios (#426, spec #424).
> **Aplica a:** `pos-system-server/src/shared/infra/db/pg.ts` y `/api/v1/ready`.

Si PostgreSQL se reinicia o la red se corta, la API sigue viva y `/api/v1/ready` responde 503 hasta que la base vuelve. Para eso la comprobación usa su propio pool `pg` de una conexión, con dos cuidados:

- **Escucha el evento `error` del pool y no hace nada con él.** Una conexión inactiva que muere emite ese evento y, sin quien lo escuche, Node termina el proceso. La siguiente comprobación abre otra conexión.
- **El pool se crea en la primera comprobación, no al importar.** Importar la app no abre conexiones (las pruebas y `tsc` corren sin base) y una `DATABASE_URL` que falta es un 503, no un fallo al arrancar.
