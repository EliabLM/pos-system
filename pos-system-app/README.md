# pos-system-app

App móvil de POS Ágil: Expo SDK 58 con expo-router. Se inicia sesión con la cuenta de la web
y tiene seis pestañas. La app abre en **Inicio**:

- **Inicio:** la portada. Las **ventas del día**, el **número de ventas** y el **ticket promedio**,
  cada uno frente a ayer (`GET /api/v1/dashboard/kpis`), y las **alertas de stock**
  (`/dashboard/stock-alerts`), las críticas primero y después las que se agotan antes: se ven 5 y
  «Ver las N alertas» muestra el resto. Tocar una abre el producto, donde el propietario registra
  una Entrada, una Salida o un Ajuste. El propietario elige la tienda; el administrador ve solo la suya. Se
  actualiza al deslizar hacia abajo y al volver a la pestaña. Sin red avisa con «Reintentar» y
  conserva lo que ya estaba en pantalla.
- **Productos:** la lista de la organización (`GET /api/v1/products`), con búsqueda por
  nombre, SKU o código de barras, carga al deslizar y refresco deslizando hacia abajo. Cada
  producto muestra miniatura (o la inicial), precio, stock y las marcas «Stock bajo» (en el
  mínimo o por debajo, en ámbar) y «Agotado» (0). Se filtra por categoría y por marca (`GET /api/v1/categories` y `/brands`, que se piden al abrir el selector); los filtros se combinan con la búsqueda y se quitan uno a uno o todos a la vez. Si falla un refresco o la página siguiente, la
  lista se queda y aparece el error con «Reintentar». Al tocar un producto se abre su detalle
  (`GET /api/v1/products/{id}`): precio de venta, stock, stock mínimo, categoría, marca, unidad,
  SKU, código de barras e imagen; el costo solo lo ve el propietario. El propietario puede
  **Editar** el precio de venta (`PATCH /api/v1/products/{id}`) y **Cambiar foto**, con la cámara o
  la galería: si pasa de 1600 px de lado mayor, la app la reduce (`expo-image-manipulator`, un módulo
  nativo: hace falta un development build nuevo), la sube (`POST /api/v1/images`) y solo entonces se asocia al producto. Sin red
  avisa y «Reintentar» envía lo que faltó. También registra una **Entrada** (unidades
  que llegaron sin compra, `POST /api/v1/stock-movements/entries`), una **Salida** (daño o consumo,
  con su motivo, `/exits`) o un **Ajuste** (la cantidad contada, aunque sea 0, `/adjustments`), desde
  el detalle o desde Inventario: una sola pantalla con el stock actual y el proyectado; una salida
  que no alcanza no se guarda. Sin red, valen las reglas de «Cuando no hay respuesta». El propietario además **Desactiva** (con
  confirmación), **Reactiva** o **Elimina** el producto (`PATCH` y `DELETE /api/v1/products/{id}`,
  #639): un desactivado no sale al vender y el chip «Activos» de la lista deja ver los desactivados
  o todos; si tiene compras o ventas, eliminar muestra el mensaje de la API y ofrece desactivarlo.
  El administrador no ve estas opciones.
- **Compras** (propietario, en «Más»; el botón «Compras pendientes» de Productos abre la misma
  pantalla): las compras por estado (`GET /api/v1/purchases`), abiertas en Pendientes. **Nueva**
  pide fecha, proveedor, productos con cantidad y precio, y notas, y la deja pendiente
  (`POST /api/v1/purchases`) o además la recibe. El detalle (`GET /api/v1/purchases/{id}`) deja
  **Recibir**, que dice el stock nuevo de cada producto (`POST /api/v1/purchases/{id}/receive`), o
  **Cancelar compra** (`POST /api/v1/purchases/{id}/cancel`), ambas solo si está pendiente y
  después de confirmar. Sin red, «Reintentar» envía la misma `Idempotency-Key`.
- **Vender:** el carrito de una venta en tu turno abierto. Buscas productos por nombre, SKU o
  código, ajustas cantidades (nunca más que el stock; un producto agotado dice «Sin stock» y no
  se agrega) y ves el total. Eliges el vendedor y, si quieres, el cliente, y cobras con uno o
  varios medios de pago (con uno solo y el monto vacío, cobra el total) o la dejas **a crédito**
  con su fecha de vencimiento y, si hay, el pago inicial (`POST /api/v1/sales`). Al confirmar ves
  el número de la venta. Sin turno abierto dice «Abre un turno para vender» y lleva a Turno; con el
  turno en cierre no vende. Puedes agregar productos sin stock y pasar del stock: cada línea dice
  lo que falta.
  Sin red avisa y «Reintentar» envía la misma `Idempotency-Key`. La app vende con la fecha de hoy.
  Si eres administrador y falta stock, el botón pasa a **Enviar para aprobación**
  (`POST /api/v1/pending-sales`); no se cobra ni se descuenta nada mientras el propietario decide.
  También lo ofrece si al cobrar ya no alcanza. Si eres propietario, al cobrar sale un popup con lo
  que falta: **Aprobar** registra la venta con su entrada automática (`approveWithoutStock`) y
  **Rechazar** vuelve al carrito.
- **Ventas pendientes de aprobación** (administrador): arriba de la lista de ventas, las que
  enviaste con su estado (pendiente, aprobada, rechazada por el propietario, cancelada). Su detalle
  (`GET /api/v1/pending-sales/{id}`) dice lo que falta y, mientras espera, **Retirar solicitud**
  (`POST /api/v1/pending-sales/{id}/withdraw`).
- **Ventas por aprobar** (propietario): botón en Vender, con cuántas esperan (también como contador
  de la pestaña). La lista dice quién la pidió, la tienda, los productos, lo que falta y el total, y
  se actualiza sola cada 15 s. En el detalle, **Aprobar** (`POST /api/v1/pending-sales/{id}/approve`)
  o **Rechazar** (`/reject`), después de confirmar.
- **Ventas** (botón «Ver ventas» en Vender, con o sin turno): la lista (`GET /api/v1/sales`) de
  tu tienda si eres administrador, de todas si eres propietario, con filtros por estado (pagadas,
  a crédito, vencidas, anuladas), por fechas y, para el propietario con varias tiendas, por tienda;
  carga al deslizar y marca las vencidas. Al tocar una venta se abre su detalle
  (`GET /api/v1/sales/{id}`): productos, pagos, saldo por cobrar, vendedor y cliente. Si es a
  crédito y debe algo, ahí se **abona** (`POST /api/v1/sales/{id}/payments`): monto, medio de pago
  y referencia opcional, en tu turno abierto. Sin turno dice «Abre un turno para abonar»; con el
  turno en cierre, «Este turno está en cierre». Sin red avisa y «Reintentar» envía la misma
  `Idempotency-Key`. Editar o borrar un abono se hace en la web. Si la venta no está anulada,
  **Anular venta** pide el motivo y la anula (`POST /api/v1/sales/{id}/cancel`); si la API no deja
  (rol, turno en cierre o falta de turno para la devolución) muestra por qué, y sin red
  «Reintentar» envía la misma `Idempotency-Key`.
- **Clientes:** la lista de la organización (`GET /api/v1/customers`), con búsqueda por nombre,
  documento o teléfono, carga al deslizar, refresco deslizando hacia abajo y el error con
  «Reintentar». Al tocar un cliente se abre su detalle (`GET /api/v1/customers/{id}`):
  su **saldo por cobrar** (`GET /api/v1/customers/{id}/balance`), sus ventas a crédito (las
  vencidas marcadas; al tocar una se abre la venta) y sus abonos, y debajo identificación (tipo y
  número de documento) y contacto (teléfono, correo, dirección, ciudad y departamento).
- **Turno:** si tienes un turno abierto, su caja, tienda, hora de apertura y base
  (`GET /api/v1/shifts/current`), con sus ingresos, retiros y número de ventas
  (`GET /api/v1/shifts/current/summary`), sin el efectivo esperado. Ahí registras un retiro o un
  ingreso con monto y motivo (`POST /api/v1/shifts/{id}/movements`); no se editan ni se borran, un
  error se corrige con el movimiento contrario. Si no, las cajas a las que puedes entrar, libres o abiertas y por
  quién (`GET /api/v1/shifts/options`), y abrir uno (`POST /api/v1/shifts`): eliges una caja libre
  y escribes la base que contaste; lo contado en el último cierre de esa caja aparece solo como
  referencia, con la diferencia de apertura. Sin red o con un error del servidor avisa;
  «Reintentar» envía la misma `Idempotency-Key`, así que un reintento no guarda dos veces. Debajo
  está el historial (`GET /api/v1/shifts`): tus turnos, o todos si eres propietario, con filtros
  por día (`DD/MM/AAAA`) y por caja, y carga al deslizar. Tocar un turno cerrado abre su reporte de
  cierre (`GET /api/v1/shifts/{id}/report`).
  Con turno abierto, **Cerrar turno** hace el cierre ciego en dos pasos: escribes el efectivo
  contado (queda fijo, `POST /api/v1/shifts/{id}/count`) y solo entonces ves el esperado y el
  descuadre; cierras con la nota (`POST /api/v1/shifts/{id}/close`), obligatoria si hay descuadre.
  Si sales antes de cerrar, al volver el turno está **en cierre** y solo pide la nota.
  El propietario ve además los **turnos sin cerrar** de otras personas, con su responsable y desde
  cuándo (`GET /api/v1/shifts/unclosed`), y puede hacer el **cierre forzado**: en uno abierto
  cuenta el efectivo y cierra con la nota; en uno en cierre vale el conteo registrado y solo
  agrega la nota (`POST /api/v1/shifts/{id}/force-close`).
  Cerrar un turno, de cualquiera de las dos formas, cancela sus ventas pendientes de aprobación y
  la app dice cuántas fueron.
- **Más (#628, spec #622):** la sexta pestaña, arriba la tarjeta de la persona (nombre y rol), que abre «Mi perfil» (quién eres, `GET /api/v1/me`, y «Asistentes conectados»), y debajo el grupo «Tu negocio», una lista de secciones (`src/features/more/sections.ts`, cada una con los roles que la ven; el vendedor no entra a la app) que hoy trae «Reportes», «Gastos» y «Bitácora del negocio», solo del propietario; el administrador no ve el grupo; al pie va «Cerrar sesión», para los dos roles. Agregar una sección es agregar una entrada al arreglo, sin tocar las pestañas.
- **Reportes** (#632), desde «Más» y solo del propietario: la lista por grupos, como en la web, con los 3 financieros (estado de resultados, rentabilidad y entradas y salidas de dinero, #633; `GET /api/v1/reports/financial/*`), los 3 de clientes (mejores clientes, segmentos y retención, #635; `GET /api/v1/reports/customers/*`) y los 5 reportes de ventas (detalladas, por producto, por categoría, por método de pago y por vendedor; `GET /api/v1/reports/sales/*`). Cada reporte tiene los filtros Hoy, 7 días, Este mes (con el que abre; Retención abre en los últimos 12 meses), Mes pasado y Rango, en días de Colombia y hasta 366 días, y la tienda como en el Inicio. **Exportar** baja el Excel de la API (`…/export`, que deja el registro en la Bitácora) y abre el menú de compartir del teléfono (`expo-sharing`, un módulo nativo: hace falta un APK nuevo); si falla, avisa y se reintenta. También están los 4 de inventario (estado, movimientos, valoración y rotación, #634; `GET /api/v1/reports/inventory/*`), sin tienda o sin filtros como en la web. Cómo se agrega uno: [docs/features/reportes](../docs/features/reportes/README.md#los-reportes-en-la-app-632).
- **Gastos** (#636), desde «Más», solo del propietario: lista con el total y filtros por fechas, categoría y tienda, detalle, y registrar, editar y borrar un gasto (`/api/v1/expenses`). No pasa por la caja. «Categorías» (#637) las crea, renombra, desactiva y borra (`/api/v1/expense-categories`). Ver [`docs/features/gastos`](../docs/features/gastos/README.md).
- **Bitácora del negocio** (#603), desde «Más»: lo que pasó en el negocio, por día, con «Cargar más» (`GET /api/v1/audit-logs`), filtros por sobre qué (los ocho temas), por quién (una persona, también una dada de baja, de `GET /api/v1/users`, o el asistente) y por fechas de Colombia (DD/MM/AAAA), que funcionan juntos en una hoja de filtros, y el detalle de cada registro (`GET /api/v1/audit-logs/{id}`) con el antes y el después de cada campo y un botón a la venta, el producto o la compra. El administrador no ve la sección y, si llega a la ruta, vuelve al inicio.

### Cuando no hay respuesta

Si una venta, una solicitud de aprobación, un abono, una anulación, un retiro o ingreso, la apertura,
un paso del cierre, una Entrada, una Salida o un Ajuste queda sin respuesta o con un error 5xx, no se sabe si se
guardó. Sus datos quedan bloqueados y hay dos salidas: «Reintentar», que repite la misma petición con
la misma `Idempotency-Key`, o «Descartar», que vuelve a leer lo que dice si se guardó y luego deja
escribir otra vez. Salir de la pantalla, cerrar el turno o cerrar sesión avisa antes
([ADR 0051](../docs/adr/0051-la-app-conserva-el-intento-mientras-no-sabe-si-se-guardo.md)).

## Instalar el APK en un celular Android

No hace falta cuenta de GitHub. Desde el navegador del celular:

1. Abre <https://github.com/EliabLM/pos-system/releases/download/app-preview/pos-agil.apk> y
   descarga el archivo.
2. Abre la descarga. Si Android pide permiso para "instalar apps desconocidas", dáselo al
   navegador y vuelve atrás.
3. Toca **Instalar**. Si Play Protect avisa que no conoce la app, elige instalar de todas
   formas: el APK va firmado con una clave de depuración.

La app queda como `pos-system-app` y usa `https://api.posagil.com`: se entra con la cuenta de
la web. Para actualizar, baja el archivo otra vez e instálalo encima.

En un emulador: `adb install -r pos-agil.apk`.

El APK sale de [`app-apk.yml`](../.github/workflows/app-apk.yml) cuando una fusión a `main`
cambia la app, sus paquetes o sus dependencias. La
[Release `app-preview`](https://github.com/EliabLM/pos-system/releases/tag/app-preview) dice
de qué commit se compiló. Para volver a compilarlo: `gh workflow run app-apk.yml`.

## Comandos

Desde la raíz del repo, `pnpm install` instala todo (Node 24, ver `.nvmrc`) y
`pnpm -r --filter './packages/*' build` compila los paquetes que la app importa
(`@pos/api-client` y `@pos/dto-types`). Desde esta carpeta:

```bash
pnpm typecheck   # tsc --noEmit (corre en la CI)
pnpm lint        # eslint . (corre en la CI)
pnpm test        # vitest (lógica de la sesión) y Jest (pantallas); corre en la CI
pnpm start       # Metro para el development build ya instalado
```

La app es solo para Android e iOS: en el navegador no puede iniciar sesión (la API no abre
CORS y `expo-secure-store` no existe allí).

## API

`EXPO_PUBLIC_API_URL` es el origen de la API, sin `/api/v1`; sin definirla se usa
`https://api.posagil.com`. Para otra, copia `.env.example` a `.env.local` y reinicia Metro
con `pnpm start --clear`. Con una API local, el celular necesita la IP del computador (no
`localhost`) y esa misma URL como `BETTER_AUTH_URL` de la API.

## Sesión

- `@better-auth/expo` guarda la cookie de la API (`pos-api.session_token`) en
  `expo-secure-store` (Keychain en iOS, Keystore en Android).
- `src/features/session/session.ts` es lo único que entra, sale y pregunta quién está dentro.
  Un 401 de cualquier llamada hecha con su cliente borra la sesión y vuelve al inicio.
- Antes de pedir `/me` llama a `/api/auth/get-session`: así el celular recibe el nuevo
  vencimiento (7 días desde el último uso).

## Pruebas

- `*.test.ts` corren con vitest en Node: la lógica sin pantallas.
- `*.test.tsx` corren con Jest (`jest-expo`) y React Native Testing Library sobre las rutas
  reales (`renderRouter` de `expo-router/testing-library`). La API es la simulada de
  `test/stubs/fake-api.ts`, la misma de las pruebas de sesión: cada prueba la instala con
  `serveWith()` y `expo-secure-store` queda en memoria (`test/setup-screens.ts`).
- En RNTL 14 `render`, `fireEvent` y `act` son asíncronos: siempre con `await`. El router
  activa los temporizadores falsos de Jest; `findBy…` y `waitFor` los adelantan.
- Una lista virtualizada solo dibuja las primeras filas: para probar la carga al deslizar,
  `api.pageSize` acorta las páginas de la API simulada.

## Development build

Para programar, la app usa `expo-dev-client`, no Expo Go. Ese binario se compila **en tu
computador**; la CI solo compila el APK de `app-preview`, y en el VPS no se compila nada.

Android (necesita Android Studio con su SDK y JDK, y un emulador o un celular con
depuración USB):

```bash
pnpm android     # expo run:android: genera android/, compila, instala y abre la app
```

iOS (solo en un Mac con Xcode):

```bash
pnpm ios         # expo run:ios
```

Las carpetas `android/` e `ios/` se generan y no se versionan. Después de la primera
compilación basta `pnpm start`; hay que volver a compilar al cambiar dependencias nativas o
`app.json`.

El identificador de la app en las dos plataformas es `com.posagil.app`.
