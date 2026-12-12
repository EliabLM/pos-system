# Una caída de la base de datos no tumba la API

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada desde la Fase 1; escrita aquí en la limpieza de comentarios (#426, spec #424).
> **Aplica a:** `pos-system-server/src/shared/infra/db/pg.ts`, `/api/v1/ready` y las rutas `/api/health` y `/api/ready` de la web.

Si PostgreSQL se reinicia o la red se corta, la API sigue viva y `/api/v1/ready` responde 503 hasta que la base vuelve. Para eso la comprobación usa su propio pool `pg` de una conexión, con tres cuidados:

- **Escucha el evento `error` del pool y no hace nada con él.** Una conexión inactiva que muere emite ese evento y, sin quien lo escuche, Node termina el proceso. La siguiente comprobación abre otra conexión.
- **El pool se crea en la primera comprobación, no al importar.** Importar la app no abre conexiones (las pruebas y `tsc` corren sin base) y una `DATABASE_URL` que falta es un 503, no un fallo al arrancar.
- **El 503 no dice por qué falló** (#429). El error del driver puede traer el servidor, el puerto o pistas de la credencial, y la ruta es pública.

`/api/v1/health` no consulta la base: solo dice que el proceso responde. Ninguna de las dos rutas cuenta en el límite de peticiones ([0034](./0034-cada-entrada-de-la-api-tiene-su-limite.md)).

## En la web

Ampliado en la limpieza de comentarios (#432, spec #424).

La web reparte igual las dos preguntas. `/api/health` no consulta la base, y es la que usa la comprobación de salud de su imagen: con PostgreSQL caído el contenedor no se reinicia. `/api/ready` corre `SELECT 1` y responde 503 sin el error del driver.

El middleware de la web deja pasar las dos sin cookie: las consulta la infraestructura (Docker, Coolify), no una persona.
