# Las pruebas guardián leen el código de la web

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#436, spec #424).
> **Aplica a:** `pos-system-client/test/*-guard.test.mjs`.

Algunas reglas no las ve ni el tipo ni una prueba de comportamiento: una action nueva que no pide sesión funciona perfecto. Las pruebas guardián leen el código fuente y fallan cuando alguien se salta la regla. Sus excepciones están listadas en cada archivo: agregar una es una decisión que se ve en la revisión.

## Quién puede ejecutar qué

- **Server actions** (`actions-guard`): toda función exportada de un archivo `'use server'` de `src/actions` llama a `getActor()` o `requireActor()`. Las excepciones son cerrar sesión, leer el usuario actual y `createOrganization`, la única que puede usar `requireOnboardingUser`. Re-exportar desde un archivo `'use server'` cuenta como falta: escondería actions al guardián, y `export type {…}` además hace que `pnpm dev` responda 500 con Turbopack (#194).
- **Route handlers** (`route-handlers-guard`): cada método de un `route.ts` comprueba la sesión, él o una función de su archivo. El middleware no basta: su `matcher` deja fuera las rutas que terminan en `.png`, `.webp`, `.css`, `.js` y similares, y esas peticiones llegan al handler sin pasar por él. Son públicas las de Better Auth, leer una imagen y las dos de estado; subir una imagen pide sesión.
- **`systemDb`** (`system-db-guard`): ver [0016](./0016-el-actor-abre-el-aislamiento.md).
- **Stock** (`stock-writes-guard`): ninguna action actualiza `products.current_stock` ([0014](./0014-el-stock-es-una-cadena-de-movimientos.md)); el `create` del producto pasa.

## Cómo se ve

- **Colores** (`chart-theme-guard`): las variables de `globals.css` ya son colores `oklch()` completos, así que envolverlas en `hsl(var(--x))` es inválido: el SVG las pinta negras y el `box-shadow` se pierde. Recharts además trae colores fijos que hay que reemplazar: el resaltado de la barra bajo el cursor es gris claro, que deslumbra en tema oscuro, y una leyenda de barras coloreadas solo con `<Cell>` sale negra.
- **`FormControl`** (`form-control-guard`): pasa `id` y los atributos `aria-*` a su único hijo. Si envuelve un `<div>`, la etiqueta deja de apuntar al campo y el lector de pantalla no anuncia el error.
- **Español** (`table-copy-guard` y `ui-copy-guard`): buscan palabras en inglés que ya se corrigieron. No son un corrector: una palabra inglesa nueva pasa. «Email», «Stock», «Total» y «Ticket» son de uso corriente y valen.
- **Buscadores** (`search-limit-guard`): un campo de búsqueda lleva `maxLength={SEARCH_MAX_LENGTH}`, el mismo máximo que valida el servidor. Sin él la action rechaza la búsqueda y la pantalla no lo dice (#543). Lo reconoce por el nombre: un `value` con «search».
- **Carga de las tablas** (`table-loading-guard`): ver [0062](./0062-las-tablas-cargan-desde-el-componente-compartido.md). Su lista son los archivos con tabla que usan `Skeleton` en algo que no es la tabla.
- **Dinero** (`money-input-guard`): ver [0042](./0042-un-campo-de-dinero-borrado-pasa-nan.md).
