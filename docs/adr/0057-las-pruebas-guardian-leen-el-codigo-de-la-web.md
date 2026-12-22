# Las pruebas guardián leen el código de la web

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#436, spec #424).
> **Aplica a:** `pos-system-client/test/*-guard.test.mjs`. Revisada en #680: la guardián de actions pasó a vigilar que la web no tenga base de datos y se borró la de stock.

Algunas reglas no las ve ni el tipo ni una prueba de comportamiento: una action nueva que no pide sesión funciona perfecto. Las pruebas guardián leen el código fuente y fallan cuando alguien se salta la regla. Sus excepciones están listadas en cada archivo: agregar una es una decisión que se ve en la revisión.

## Quién puede ejecutar qué

- **La web no toca la base** (`actions-guard`, desde #680): falla si aparece un `'use server'` en `src`, si existe la carpeta `src/actions`, si un archivo importa Prisma de servidor (`@prisma/*`, `pg`, `@pos/core/db`, `@pos/core/prisma/client`, `@pos/core/prisma-client`, `@pos/core/actor`, `@pos/core/tenant-db`) o si el código lee `DATABASE_URL`, `DIRECT_URL`, `UPLOADS_DIR` o `S3_*`. También falla si el servicio `client` de `docker-compose.yml` o el `Dockerfile` de la web vuelven a recibirlos o a generar Prisma. De `@pos/core` la web importa tipos, enums (`@pos/core/prisma/browser`) y funciones puras. Antes vigilaba que cada action llamara a `getActor()`: ya no hay actions.
- **Route handlers** (`route-handlers-guard`): cada método de un `route.ts` comprueba la sesión, él o una función de su archivo. El middleware no basta: su `matcher` deja fuera las rutas que terminan en `.png`, `.webp`, `.css`, `.js` y similares, y esas peticiones llegan al handler sin pasar por él. Son públicas el reenvío a la API y las dos de estado (la readiness pregunta a la API si está lista).
- **`systemDb`** (`system-db-guard`): ver [0016](./0016-el-actor-abre-el-aislamiento.md).

## Cómo se ve

- **Colores** (`chart-theme-guard`): las variables de `globals.css` ya son colores `oklch()` completos, así que envolverlas en `hsl(var(--x))` es inválido: el SVG las pinta negras y el `box-shadow` se pierde. Recharts además trae colores fijos que hay que reemplazar: el resaltado de la barra bajo el cursor es gris claro, que deslumbra en tema oscuro, y una leyenda de barras coloreadas solo con `<Cell>` sale negra.
- **`FormControl`** (`form-control-guard`): pasa `id` y los atributos `aria-*` a su único hijo. Si envuelve un `<div>`, la etiqueta deja de apuntar al campo y el lector de pantalla no anuncia el error.
- **Español** (`table-copy-guard` y `ui-copy-guard`): buscan palabras en inglés que ya se corrigieron. No son un corrector: una palabra inglesa nueva pasa. «Email», «Stock», «Total» y «Ticket» son de uso corriente y valen.
- **Buscadores** (`search-limit-guard`): un campo de búsqueda lleva `maxLength={SEARCH_MAX_LENGTH}`, el mismo máximo que valida el servidor. Sin él la action rechaza la búsqueda y la pantalla no lo dice (#543). Lo reconoce por el nombre: un `value` con «search».
- **Carga de las tablas** (`table-loading-guard`): ver [0062](./0062-las-tablas-cargan-desde-el-componente-compartido.md). Su lista son los archivos con tabla que usan `Skeleton` en algo que no es la tabla.
- **Dinero** (`money-input-guard`): ver [0042](./0042-un-campo-de-dinero-borrado-pasa-nan.md).
