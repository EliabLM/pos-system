# Decisiones de arquitectura, por zona

Antes de cambiar código, busca su zona y lee los ADR de la fila. Los de **Todo el repo** aplican siempre. El código no lleva comentarios ni referencias a los ADR: este índice es el único camino.

Un ADR nuevo se anota aquí en el mismo PR, en todas las zonas que toca.

| Zona | Código | ADR |
| --- | --- | --- |
| Todo el repo | `packages/core`, `pos-system-server`, `pos-system-client`, `pos-system-app` | [0002](./0002-nucleo-unico-con-dos-entradas.md): núcleo único; ninguna regla de negocio se escribe en una entrada |
| Ventas, abonos y turnos | adaptadores de ventas, abonos y turnos en `packages/core/src`; `sales/` y `shifts/` de la API; pantallas de caja de la web y la app | [0001](./0001-turno-cerrado-inmutable.md): toda venta va en un turno y un turno cerrado no cambia |
| Escrituras de la API | `@pos/core/idempotency`, rutas de `/api/v1` que escriben, mutaciones de `pos-system-app` | [0003](./0003-idempotencia-de-las-escrituras.md): `Idempotency-Key` obligatoria y sus excepciones |
| Asistente (MCP) | `pos-system-server/src/assistant/`, `@pos/core/assistant-operations` | [0004](./0004-mcp-tercera-entrada-con-confirmacion-en-dos-pasos.md): preparar y confirmar con clave firmada · [0003](./0003-idempotencia-de-las-escrituras.md) |
| Imágenes de producto | `@pos/core/images`, `pos-system-server/src/images/`, `pos-system-client/src/lib/storage/` | [0005](./0005-imagenes-en-object-storage-servidas-por-la-api.md): bucket privado servido por la API; sin bucket, 503 |
| Capa HTTP de la API | `pos-system-server/src/app.ts`, `pos-system-server/src/shared/infra/http/` | [0006](./0006-ip-del-cliente-la-resuelve-la-api.md): IP del cliente · [0007](./0007-un-solo-formato-de-error-en-la-api.md): formato de los errores · [0008](./0008-los-registros-de-la-api-no-guardan-secretos.md): registros sin secretos |
| Estado de la API | `pos-system-server/src/shared/infra/db/`, `/api/v1/ready` | [0009](./0009-una-caida-de-la-base-no-tumba-la-api.md): una caída de la base no tumba la API |
