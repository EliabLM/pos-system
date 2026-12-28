# Las escrituras de la API son idempotentes con Idempotency-Key

> **Fecha:** 2026-12-09 · **Estado:** Aceptada. Implementada en #305 (abrir turno); la usan todas las escrituras de la API que no están en las excepciones, y `confirmar` del asistente ([0004](./0004-mcp-tercera-entrada-con-confirmacion-en-dos-pasos.md)).
> **Aplica a:** `@pos/core/idempotency`, toda ruta de `/api/v1` que escribe y las mutaciones de `pos-system-app`.

## Contexto

La app móvil escribe por la red del celular, que se cae a mitad de una petición. Si el turno se abrió pero la respuesta no llegó, la app no sabe si quedó guardado y lo natural es reintentar. Sin protección, un reintento abre dos veces, registra dos retiros o cobra dos veces. La app no guarda nada sin conexión (#30 queda fuera), así que el único riesgo es el reintento.

## Decisión

- Toda operación de `/api/v1` que escribe, salvo las excepciones de abajo, exige el encabezado `Idempotency-Key`: un UUID nuevo por **intento**. La app lo crea al empezar el intento y lo reutiliza en cada reintento; cambiar los datos es otro intento, con otra clave.
- Misma clave y mismo cuerpo: la API devuelve la respuesta guardada (mismo estado y mismo cuerpo) sin repetir la operación. Misma clave con otro cuerpo, u otra operación: 422.
- Se guarda solo la respuesta de una operación que salió bien. Si la operación falla (409, 403, 422…), la clave no queda guardada y un reintento la vuelve a intentar.
- La respuesta se guarda y se devuelve ya pasada por JSON, también la primera vez. Así la original y la repetida son idénticas: un `Decimal` o una fecha no cambian de forma en el reintento.
- Las claves son por organización y por persona (`idempotency_keys`, con RLS) y cuentan 24 horas. Cada escritura con clave borra primero las vencidas de esa persona.
- El cuerpo se compara por un hash SHA-256 de la operación y del cuerpo ya validado, con las claves ordenadas: el orden de los campos no cambia el hash.
- Reclamar la clave, hacer la operación y guardar la respuesta van en **una sola transacción** (`runIdempotent` de `@pos/core/idempotency`). Dos peticiones con la misma clave a la vez se esperan en el índice único: la segunda repite la respuesta de la primera, o hace la operación si la primera falló.
- En el núcleo vive el mecanismo; la entrada (Express) lee y valida el encabezado y declara la ruta `idempotent` para que el contrato OpenAPI lo documente. Las server actions de la web no lo usan: la web no reintenta sola.

- **Excepciones (spec #340):** las escrituras del propietario que administran el negocio no exigen la clave:
  - **Productos** (`POST` y `PATCH /products`, #350). Repetir una edición deja lo mismo (el cambio de precio se audita una sola vez) y repetir un alta con SKU o código de barras choca con ellos (409). Un producto sin ninguno de los dos sí puede quedar duplicado por un reintento: el propietario lo desactiva.
  - **Catálogos** (categorías, marcas, unidades de medida, métodos de pago y vendedores, #348) y **configuración** (tiendas, cajas, proveedores y claves de configuración, #349). Repetir un alta choca con el nombre o la clave únicos (409) y repetir una edición deja lo mismo. Un proveedor sin NIT ni correo es el otro caso que un reintento puede duplicar.
  - **Usuarios y membresías** (`PATCH /users/{id}`, `/password`, `DELETE` y `/restore`, #355, spec #342): repetir una edición o una contraseña deja lo mismo (cerrar otra vez las sesiones no cambia nada), y repetir una baja o una restauración responde 404 sin tocar nada.
  - **Invitaciones** (`POST /invitations` y `DELETE /invitations/{id}`, #356, spec #342): reinvitar reemplaza la invitación pendiente, así que un reintento deja una sola (con otro enlace), y cancelar dos veces responde 404 sin tocar nada.
  - **Subir una imagen** (#347, [ADR 0005](./0005-imagenes-en-object-storage-servidas-por-la-api.md)): un reintento crea una imagen que ningún producto usa, que quita el barrido que Ops corre a mano (#384).
  - **Cancelar una compra** (`POST /purchases/{id}/cancel`, #353): repetirlo responde 409, porque ya está cancelada, sin tocar nada. Crearla y recibirla sí llevan la clave.
  - **Editar y borrar un gasto** (`PATCH` y `DELETE /expenses/{id}`, #574, spec #573): repetir una edición deja lo mismo y no vuelve a auditar, y repetir un borrado responde 404 sin tocar nada. Registrarlo sí lleva la clave.
  - **Categorías de gasto** (`POST`, `PATCH` y `DELETE /expense-categories`, #576, spec #573): repetir un alta choca con el nombre (409), repetir una edición deja lo mismo y no vuelve a auditar, y repetir un borrado responde 404 sin tocar nada.
  - **Editar, desactivar, reactivar y eliminar un cliente** (`PATCH` y `DELETE /customers/{id}`, #645, spec #625): repetir una edición deja lo mismo y no vuelve a auditar, y repetir un borrado responde 404 sin tocar nada. Crearlo sí lleva la clave: un cliente sin documento ni correo se podría duplicar.
  - **Borrar un movimiento de stock** (`DELETE /stock-movements/{id}`, #352): repetirlo responde 404 sin tocar nada. Aunque el anterior pase a ser el último, su id es otro.

- **Excepción (spec #808, #811):** reenviar la confirmación del correo (`POST /me/email-confirmation`) no exige la clave. Repetirla envía otro enlace y el anterior deja de servir, así que un reintento deja un solo enlace válido; el límite de 3 por hora acota los correos.

- **Excepción (spec #808, #812):** encender o apagar el aviso en «Mi perfil» (`PATCH /me/notice-preferences`) no exige la clave. Manda el valor final, no un cambio: repetirlo deja lo mismo y no vuelve a registrar en la Bitácora.

- **Excepción (spec #808, #813):** apagar el aviso desde el enlace del correo (`POST /notice-unsubscribe`, pública y sin sesión) no exige la clave. Manda el valor final, no un cambio: repetirlo, también por un cliente de correo que reintente la baja con un clic, deja lo mismo y no vuelve a registrar en la Bitácora.

- **Excepción (spec #893, #903):** registrar que se abrió WhatsApp con el mensaje de cobro (`POST /accounts-receivable/customers/{id}/collection-message/opened`) no exige la clave. No mueve dinero ni stock y solo guarda el día y quién, sin el texto. Repetirlo suma otra fila del mismo día y no cambia ninguna cifra ni la advertencia de un segundo mensaje, que ya existía con la primera; por eso no se guarda una respuesta por clave.

- **Excepción (spec #342, #357):** crear la organización (`POST /organizations`) no exige la clave. Las claves se guardan por organización y quien llama todavía no tiene una. Una persona solo puede crear una organización: repetir la petición responde 403 y dos a la vez se esperan en la base (la segunda recibe 409). El cliente que no recibió la respuesta pregunta `GET /me`.

## Opciones consideradas

- **Encabezado opcional**: descartada. Un cliente que lo olvida queda sin protección justo en el caso que la regla quiere cubrir; obligatorio, el error aparece en desarrollo.
- **Guardar la clave como «en curso» y responder 409 a la segunda petición mientras tanto** (el modelo de Stripe): descartada. Pide un estado intermedio que puede quedar huérfano si el proceso muere, y el cliente tendría que reintentar otra vez. La transacción única evita los dos problemas a cambio de mantener la transacción abierta mientras dura la operación, que es corta.
- **Guardar también las respuestas de error**: descartada. Un 409 por caja ocupada deja de ser cierto cuando la caja se libera, y repetirlo durante 24 horas bloquearía un reintento legítimo.
- **Detectar duplicados por el contenido** (mismo monto y motivo en poco tiempo): descartada. Dos retiros iguales seguidos pueden ser reales; solo el cliente sabe si es el mismo intento.

## Consecuencias

- Una ruta nueva que escribe y no es una excepción se declara con `idempotent: true`, lee la clave con `idempotencyKeyOf()` y envuelve su caso de uso en `runIdempotent()`. El caso de uso recibe la transacción y no debe hacer consultas después de un error de PostgreSQL dentro de ella (la transacción ya quedó abortada); por eso `openShift` decide el mensaje de un choque de índices por el nombre del índice.
- La tabla crece con una fila por escritura de la API; la limpieza por persona la mantiene acotada. Si llega a pesar, se puede añadir un borrado periódico sin cambiar el contrato.
- `@pos/api-client` trae `newIdempotencyKey()` y la app usa `useIdempotentMutation()`, que conserva la clave mientras no se sepa si la escritura quedó guardada: sin respuesta o con un 5xx (#306).
