# Aviso de vencimientos

Correo que recibe el propietario a las 7:00 a. m. de Colombia cuando una cuota por pagar a un proveedor vence en 3 días, vence hoy o venció ayer, y cada lunes mientras haya algo vencido (GLOSSARY.md: «Aviso de vencimientos», «Correo confirmado»; [ADR 0071](../../adr/0071-el-aviso-de-vencimientos-sale-por-correo-confirmado.md)). Spec #808. Las cifras salen del mismo cálculo de [Cuentas por pagar](../cuentas-por-pagar/README.md) ([ADR 0015](../../adr/0015-una-cifra-se-calcula-en-un-solo-lugar.md)).

## Qué hay (#810)

- **Núcleo, sin correos:** `@pos/core/due-notice` (`dueNoticeOf`) recibe las deudas con sus cuotas y el momento, y responde si toca aviso, por qué (`DUE_SOON`, `DUE_TODAY`, `DUE_YESTERDAY`, `MONDAY_OVERDUE`) y qué lleva: el bloque Vencido y el de los próximos 7 días, cada uno con su total, cuántas cuotas, hasta 10 cuotas (la más vieja primero: fecha, proveedor, número, cuota) y cuántas más hay. Los totales son los del resumen de Cuentas por pagar. Una compra sin plan no tiene cuotas y no genera aviso; una cuota ya cubierta no aparece. `isDueNoticeHour` dice si es entre las 7:00 a. m. y las 12:00 m. de Colombia.
- **Quién lo recibe:** `@pos/core/due-notices` (`DUE_NOTICE_RECIPIENT_WHERE`): cada propietario con la membresía activa, en un negocio activo y no borrado, con el usuario activo, no borrado y el correo confirmado (`users.email_verified`). Cuando el propietario cambia el correo de una persona (`PATCH /api/v1/users/{id}`), `email_verified` vuelve a falso: las cifras nunca van a una dirección sin confirmar. Better Auth no permite cambiar el correo (`changeEmail` está apagado). Ahí se sumará el interruptor de «Mi perfil» (#812, #815) y lo que deje fuera un rebote (#816).
- **Registro de envíos:** tabla `notice_deliveries`, una fila única por negocio, propietario, día de Colombia y tipo de correo (`kind`: `DUE_NOTICE`), con su estado (`PENDING`, `SENDING`, `SENT`, `FAILED`), sus intentos, hasta cuándo la tiene reservada una copia de la API (`locked_until`), el id de Resend y cuándo salió. No guarda el contenido. Lleva RLS (`tenant_isolation`) como las demás tablas del negocio.
- **La tarea (API):** `pos-system-server/src/notices/`. Cada 5 minutos, entre las 7:00 a. m. y las 12:00 m. de Colombia, recorre de uno en uno los negocios con algún propietario que puede recibirlo y lee cada uno con su propio aislamiento (`runAsTenant`). Calcula el aviso en ese momento; si toca, reserva la fila de cada propietario, arma el correo y lo envía con la clave de idempotencia `notice-delivery/<id de la fila>`.
- **La hora se toma en cada reserva:** el plazo de 5 minutos cuenta desde que se toma cada fila y el límite de las 12:00 m. se revisa antes de cada una, así que una vuelta larga no deja reservas vencidas ni envía pasado el mediodía.
- **Reservar antes de enviar:** la reserva pasa la fila a `SENDING` por 5 minutos solo si estaba `PENDING` o `FAILED`, o si una reserva anterior venció. Dos copias de la API a la vez: una gana y la otra no envía. Si la API se cae en pleno envío, otra copia la retoma a los 5 minutos con la misma clave, y Resend no lo manda dos veces (recuerda la clave 24 horas). Un envío fallido queda `FAILED` y se reintenta en la siguiente vuelta; a las 12:00 m. la tarea para y ese día se salta.
- **Resend:** detrás de la interfaz propia `EmailSender` (`email-sender.ts`, `resend.ts`), con `fetch` y sin SDK. Sin `RESEND_API_KEY` la tarea no arranca y no se envía nada (lo avisa el registro al arrancar). Remitente `POS Ágil <no-responder@posagil.com>`, o `EMAIL_FROM`.
- **El correo (formato sencillo, el Design va en otro ticket):** asunto «Negocio: N cuotas por pagar a proveedores», sin montos. Texto de usted con el bloque Vencido, el de los próximos 7 días y el botón «Ver Cuentas por pagar» (`WEB_URL` + `/dashboard/accounts-payable`; la web pide entrar si hace falta y vuelve ahí). Va en HTML y en texto plano.
- **Registros de la API** ([ADR 0008](../../adr/0008-los-registros-de-la-api-no-guardan-secretos.md)): solo ids del negocio y de la fila, el intento y el estado de la respuesta de Resend. Nunca correos, enlaces ni montos.

## Hoy en producción

Ningún correo está confirmado, así que no le llega a nadie hasta que exista «Confirma tu correo» (#811). Sin la llave en Coolify la tarea ni siquiera corre.

## Pendiente en otros tickets del spec #808

Confirmar el correo y la primera mañana tras confirmar (#811), el interruptor de «Mi perfil» en la web (#812) y en la app (#815), apagarlo desde el correo, sus cabeceras de baja y el Design del correo (#813), el recordatorio del Panel (#814), los rebotes (#816) y el tope de 80 correos al día (#817).

## Pruebas

- `pos-system-server/src/notices/due-notice.test.ts`: el ejemplo de referencia de #808 día por día, las cifras del resumen, el límite de 10, compra sin plan, cuota pagada y la hora.
- `pos-system-server/src/notices/due-notices.db.test.ts` (contra Postgres, hora fijada y un proveedor de correo simulado): el ejemplo de referencia completo con su texto, a quién le llega, aislamiento entre negocios y RLS de la fila, cifras iguales al resumen, 10 por bloque, reintento con la misma clave, parar a las 12:00 m., dos tareas a la vez, la caída en pleno envío, la fila sin contenido y los registros sin datos personales.
- `pos-system-server/src/notices/resend.test.ts`: sin llave no hay envío; la petición lleva la clave de idempotencia y las dos versiones.
