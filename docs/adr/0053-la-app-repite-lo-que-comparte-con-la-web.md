# La app repite a mano lo que comparte con la web

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#435, spec #424).
> **Aplica a:** `pos-system-app/src/ui/theme.ts`, los `format.ts` y las cifras de `pos-system-app/src/features/`.

La app no importa código de la web ni de `@pos/core`. Lo que las dos muestran igual está escrito dos veces, y **quien cambia un lado revisa el otro**: ninguna prueba compara los dos.

Tampoco hay un paquete de tokens de diseño: `packages/design-tokens` solo tenía valores de relleno y ninguna aplicación lo importaba, así que se quitó (#490). Unificar las paletas en un paquete queda para un rediseño.

- **Pesos** sin centavos, como el dashboard de la web. El reporte de cierre es la excepción: muestra los centavos cuando la cifra los tiene, para que un descuadre no desaparezca al redondear. El resto de la app redondea, también el paso 2 del cierre.
- **Fechas y horas** en `America/Bogota` ([0050](./0050-los-dias-del-negocio-son-los-de-colombia.md)).
- **Reportes:** los títulos, las descripciones, los nombres de los tipos de pago y qué totales se suman de las filas (`src/features/reports/`).
- **Configuración:** los campos, las validaciones y los avisos de los formularios (`src/features/settings/`).
- **Nombres:** las severidades de las alertas de stock (Crítico, Urgente, Advertencia) y `Passport`, que se guarda así y se muestra como «Pasaporte».
- **Equipo:** los mensajes del nombre y de las contraseñas que no coinciden, los avisos y las confirmaciones de Usuarios, y quién puede cambiar la contraseña, el estado o ser eliminado (`src/features/team/`). La API vuelve a comprobarlo.
- **Precio bajo el costo:** qué productos lo están y cuánto pierden lo dice la API (`lossPerUnit`, #657); la app solo repite la comparación del precio que se escribe (`lossWhenTyped`: costo mayor que 0 y precio menor que el costo, en centavos), en el formulario de producto y en el editor del detalle, porque ese precio aún no se ha guardado (#661).
- **Cuentas por pagar:** las cuotas de la vista previa del plan, la fórmula de qué cuota reabre un pago borrado y las reglas de monto, fecha y rebaja de los formularios (`src/features/purchases/payment-plan.ts`, `purchase-payments.ts` y `purchase-discounts.ts`, #775). El estado, el saldo, lo vencido y las cuotas de una compra salen de la API; la API vuelve a comprobar todo.
- **Mensajes de inicio de sesión:** el de demasiados intentos y el de datos inválidos son los de la web. El genérico y el de sin conexión son propios. La app exige un correo válido y una contraseña, pero no el largo mínimo que pide la web.
- **Colores:** la paleta sale de `pos-system-client/src/app/globals.css`, pasada de oklch a hexadecimal (el borde oscuro, translúcido en la web, aquí es sólido). Los ámbar son de Tailwind, y en claro el rojo de «menos que ayer» es `red-700`, legible en letra pequeña. El radio es el de la web en las tarjetas y 2 px menos en los controles.

El prefijo de la cookie y el esquema están en [0036](./0036-la-api-tiene-su-propia-cookie.md), y el código `SIGN_IN_DENIED` en [0023](./0023-la-sesion-se-lee-de-la-base.md).

Los totales del carrito y de los pagos se suman en centavos enteros, para que tres unidades de 33,33 den 99,99.

Lo que se escribe en un campo de dinero se lee a la colombiana: el punto separa miles y la coma, decimales. Por eso el editor de precio llena el campo con coma; con punto, `1500.5` se leería como 15005.
