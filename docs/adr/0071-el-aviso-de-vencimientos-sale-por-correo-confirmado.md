# El Aviso de vencimientos sale por correo confirmado, desde la API

> **Fecha:** 2026-12-25 · **Estado:** Propuesta (spec #808).
> **Aplica a:** cuentas por pagar, la preferencia de avisos de "Mi perfil", la confirmación del correo y la tarea diaria de la API.

POS solo mostraba lo vencido dentro de sus pantallas: quien no entraba no se enteraba. Hasta ahora no enviaba correos, no comprobaba el correo de nadie y no tenía tareas programadas. En el grill del 25-dic con Eliab se decidió cómo avisar.

## Decisión

- **Un correo por propietario, negocio y día, a las 7:00 a. m. de Colombia.** Sale si una cuota vence en 3 días, vence hoy o venció ayer, y cada lunes mientras haya algo vencido. Trae siempre todo lo vencido y lo de los próximos 7 días, con las cifras de Cuentas por pagar ([0015](./0015-una-cifra-se-calcula-en-un-solo-lugar.md)).
- **Ninguna cifra sale a un correo sin confirmar.** El registro acepta cualquier correo, también uno ajeno o mal escrito. La confirmación se pide cuando toca el primer aviso y no cambia quién puede entrar. Usa el campo y el enlace de Better Auth (7 días); solo sirve el último enlace, y el primer aviso llega la mañana siguiente a confirmar (#811).
- **Viene encendido y cada propietario apaga el suyo**, en "Mi perfil" o desde el correo. El enlace del correo no apaga al abrirse: pide pulsar un botón, porque algunos antivirus abren los enlaces.
- **El enlace del correo para apagarlo va firmado y sin vencimiento.** Lleva la persona, el negocio y una firma HMAC con el secreto de Better Auth, así que sirve solo para esa membresía y un enlace alterado se rechaza sin decir de quién era (404 igual). No vence porque un correo viejo debe poder darse de baja, y apagar solo evita correos: cambiar `BETTER_AUTH_SECRET` los invalida todos. Abrir la página no apaga nada, solo su botón; el correo trae además `List-Unsubscribe` y `List-Unsubscribe-Post` (RFC 8058), que apagan con un `POST` sin abrir la página. Un administrador, un propietario retirado o un negocio desactivado no tienen enlace que sirva.
- **La tarea corre dentro de la API, y la base decide quién envía.** Cada aviso tiene una fila única que se reserva antes de enviar, y Resend recibe una clave de idempotencia tomada de ella. Así un reinicio o dos copias de la API no lo mandan dos veces. Reintenta hasta las 12:00 m.; después, ese día se salta.
- **La tarea no tiene actor.** Recorre los negocios de uno en uno y lee cada uno con su propio aislamiento ([0016](./0016-el-actor-abre-el-aislamiento.md)).
- **Resend, con una llave propia de POS** y un tope de 80 correos al día, configurable (`EMAIL_DAILY_LIMIT`). El plan gratis permite 100 al día para toda la cuenta, que se comparte con Alfolí. Sin llave no se envía nada.
- **El tope lo cuenta la base, no la memoria.** Un contador por día UTC (`email_quotas`, sin datos del negocio) se toma con una sola sentencia atómica antes de cada envío y se devuelve si el envío falla, así que dos copias de la API no pasan del tope. Cuenta avisos, confirmaciones y los «Reenviar». Primero salen los avisos y confirmaciones con algo vencido. Al llegar al tope, y cuando un envío agota sus reintentos, la API deja un registro de nivel `error` con `event` (`email_daily_limit_reached`, `notice_retries_exhausted`) que Ops busca en su chequeo diario, sin correos ni montos.
- **Un rebote permanente, una queja o un envío que Resend suprimió frenan los envíos** a esa dirección hasta que se confirme otra vez (#816). Para que la confirmación nueva llegue, Ops quita antes la dirección de la lista de supresión de Resend. Resend avisa a `POST /api/v1/email-events`, pública, que solo acepta la firma de Svix con `RESEND_WEBHOOK_SECRET` (5 minutos de margen; una clave vacía cuenta como ausente) y lee el cuerpo crudo. La dirección se compara exacta, sin comodines, porque escribe sin organización. La cuenta se comparte con Alfolí: cada correo de POS sale con la etiqueta `app: pos` y la ruta ignora, con 204, los que no la traen. El freno es de la dirección (`users.email_stopped_at` y `email_stop_reason`): saca a esa persona de los avisos y las confirmaciones de la tarea en todos sus negocios, así que tampoco gasta el tope. «Intentar otra vez» es el mismo «Reenviar», con su límite: si el enlace sale, quita el freno y deja el correo sin confirmar; al abrirlo vuelven los avisos. Un aviso de Resend anterior a la última confirmación o al último enlace pedido no vuelve a frenarla, y uno repetido no cambia nada. Frenar no deja registro en la Bitácora: es el estado de entrega de una dirección, como las filas de `notice_deliveries`, y se ve en «Mi perfil».

## Ampliación: ventas a crédito (spec #882, 2026-12-27, propuesta)

- **Lo que deben los clientes va en el mismo correo**, después de lo que el negocio debe, con su propio total y sin restar uno del otro: lo que deben los clientes no es plata segura.
- **Las ventas a crédito lo hacen salir solo al día siguiente de vencer y los lunes.** Antes de vencer no hay nada que cobrar, y con las reglas de las cuotas una tienda que fía mucho recibiría un correo diario.
- **Pasados 90 días de vencida, una venta ya no lo hace salir**, pero sigue sumando. Hoy una deuda perdida no se puede cerrar sin anular la venta, y haría salir el correo todos los lunes para siempre.
- **Una línea por cliente, con el nombre y sin teléfono ni documento:** son datos de un tercero.
- **Un solo interruptor** para todo el aviso, con la misma preferencia guardada.
- Descartados: un correo aparte (gasta el tope de 80 y son dos correos el mismo día) y dos interruptores (el enlace de baja tendría que preguntar cuál apagar).

## Opciones consideradas

- **Notificaciones al celular:** aplazadas (#807). Necesitan Firebase y no llegan a quien solo usa la web.
- **Enviar sin confirmar el correo, con un enlace para apagarlo:** descartada. Las cifras de un negocio podrían llegarle a un extraño, y los rebotes afectarían también los correos de Alfolí.
- **Avisar todos los días mientras haya algo vencido:** descartada. Un correo diario igual se deja de leer o termina en spam.
- **Un correo por cuota:** descartada. Quien debe a cinco proveedores recibiría cinco.
- **Una tarea programada en Coolify:** descartada. La hora quedaría fuera del repo y de las pruebas, y la fila única haría falta igual.
- **Una cola de trabajos (BullMQ con Redis):** descartada. Agrega un servicio para un envío al día.

## Consecuencias

- Quien nunca confirma su correo no recibe avisos. El Panel y el Inicio de la app se lo recuerdan.
- Quien escribió mal su correo no puede corregirlo hasta que exista #805.
- Si la API pasa toda la mañana caída, el aviso de ese día no sale. Lo vencido vuelve a salir el lunes.
- Con más de 80 correos en un día, el resto no sale. Pasar al plan pago lo decide Eliab.
- Otros avisos pueden usar el mismo envío, como el de las ventas a crédito (#882).
