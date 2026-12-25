# Conecta Claude a POS Ágil

Con esta guía usted le pregunta a Claude por su negocio y le pide las cosas con sus palabras: "¿cuánto llevo hoy?" o "véndale dos camisetas a Carlos en efectivo". Conectarlo toma unos minutos y se hace una sola vez.

_Guía para propietarios y administradores. Actualizada el 12 de diciembre de 2026._

## Lo que necesita

- El correo y la contraseña con los que entra a POS Ágil.
- Una cuenta de Claude. El plan gratuito sirve y permite agregar una conexión propia como esta.
- Un computador, con [claude.ai](https://claude.ai) en el navegador o con la aplicación de Claude.

Con ChatGPT no le recomendamos intentarlo: solo permite conectar servicios como POS Ágil en sus planes para empresas.

## Paso 1: agregue POS Ágil en Claude

Los botones de Claude pueden aparecer en inglés. Aquí van con el nombre que muestra Claude.

1. Entre a Claude y abra **Customize** (Personalizar) y luego **Connectors** (Conectores).
2. Oprima **+ Add** y elija **Add custom connector**.
3. Pegue esta dirección y oprima **Continue**: `https://api.posagil.com/mcp`
4. Como nombre escriba POS Ágil.
5. Deje el inicio de sesión como Claude lo propone (**OAuth**, con **Claude's OAuth client**) y oprima **Add**.

## Paso 2: dé el permiso

Claude le abre una página de POS Ágil. Si no se abre sola, oprima **Connect**.

1. Inicie sesión con su correo y contraseña de POS Ágil. Claude no recibe su contraseña.
2. Si usted tiene varios negocios en POS Ágil, elija cuál va a conectar.
3. Revise que la página diga **claude.ai** como asistente. Si dice otra cosa, oprima **Rechazar**.
4. Elija **Consultar** u **Operar** y oprima **Aceptar**.

## Consultar u Operar

**Consultar:** Claude solo mira. Le responde sobre productos y stock, clientes y lo que le deben, las ventas de hoy, las alertas de stock, los turnos y las ventas por aprobar. Si usted es propietario, también le resume las ventas de cualquier periodo le dice qué compras tiene por recibir y cuánto les debe a sus proveedores, qué está vencido y qué vence en los próximos 7 días. No puede registrar nada.

**Operar:** además de consultar, Claude puede registrar ventas, abonos, la apertura de su turno e ingresos y retiros de caja. Si usted es propietario, también puede aprobar o rechazar ventas sin stock y recibir compras pendientes (antes de recibir, le dice cuánto va a quedar debiendo, ya descontados los anticipos; los pagos a proveedores se anotan en POS, no con Claude).

Con cualquiera de los dos, Claude puede lo mismo que usted y nada más. Si usted es administrador, solo ve y opera su tienda, y no ve los costos, el resumen de ventas ni las compras. Con ningún permiso puede anular ventas ni cerrar turnos: eso se hace en la web o en la app.

Si no está seguro, empiece con Consultar. Para cambiar de permiso después, desconéctelo en POS Ágil y conéctelo de nuevo.

## Haga la prueba

Abra un chat nuevo en Claude, oprima el botón **+**, entre a **Connectors** y revise que POS Ágil esté activado.

Preguntas que puede hacer:

- ¿Cuánto llevo vendido hoy?
- ¿Qué productos se me están acabando?
- ¿Qué tengo que pedir primero? ¿En cuántos días se me agota?
- ¿Cuánto vale la camiseta negra y cuántas quedan?
- ¿Cuánto me debe Carlos Pérez? ¿Tiene algo vencido?
- ¿Tengo el turno abierto?
- ¿Hay ventas por aprobar?

Si usted es propietario, además:

- ¿Qué fue lo que más vendí este mes?
- ¿Quién vendió más la semana pasada?
- ¿Cuánto me entró en efectivo y cuánto por transferencia en noviembre?
- ¿Qué compras tengo pendientes por recibir?
- ¿Cuánto les debo a mis proveedores y qué tengo vencido?
- ¿Cuánto le debo a Distribuidora La Sabana?

Cosas que puede pedir con el permiso Operar:

- Abra mi turno con una base de $100.000.
- Venda dos camisetas negras a Carlos Pérez, pagadas en efectivo.
- Venda un par de tenis a crédito a Ana Gómez, para pagar el 30 de diciembre.
- Registre un abono de $50.000 a la venta A-000123.
- Saque $20.000 de la caja para el domicilio.
- Si es propietario: apruebe la venta pendiente de las camisetas.
- Si es propietario: reciba la compra de Distribuidora Sol.

## Nada se registra sin su visto bueno

Antes de registrar, Claude le muestra un resumen: productos, cantidades, precio, total y forma de pago. Léalo. Si está bien, responda que sí. Si algo no está bien, dígale qué cambiar.

Le recomendamos que en **Customize**, **Connectors**, POS Ágil, deje la acción **Confirmar** en **Always ask** (preguntar siempre). Así Claude tiene que pedirle permiso en pantalla cada vez que vaya a registrar algo.

Tenga presente:

- Para vender, abonar o mover plata de la caja necesita tener el turno abierto. Si no lo tiene, pídale a Claude que lo abra.
- Si dos tiendas tienen una caja con el mismo nombre, o una venta con el mismo número, Claude le pregunta de cuál tienda es. También puede decírsela desde el principio.
- Si no dice cómo pagó el cliente, la venta queda en efectivo. Una venta a crédito necesita fecha de pago.
- Al recibir una compra, la mercancía entra al inventario y el costo promedio de cada producto se recalcula. Claude le cuenta qué productos quedaron con Precio bajo el costo (con su costo promedio nuevo, su precio y cuánto pierde por unidad), también los que ya lo estaban. Para subir el precio, edite el producto en la web o en la app. La compra se recibe aunque algún producto quede bajo el costo, y una compra recibida no se puede deshacer.
- El resumen sirve por 10 minutos. Si pasa más tiempo, o cambian el precio o el stock, Claude le muestra uno nuevo.
- Si usted es administrador y no hay stock suficiente, la venta queda esperando la aprobación del propietario. No cobre ni entregue hasta que la apruebe.
- Si usted es propietario y no hay stock suficiente, el resumen le dice cuántas unidades faltan. Al aceptar, POS Ágil registra la entrada de esas unidades y la venta.

Lo que Claude registra aparece en la web y en la app como cualquier otra operación, y la auditoría muestra que se hizo por el asistente.

## Cómo desconectarlo

Hágalo en POS Ágil. El acceso se corta de inmediato.

- En la web: abra **Mi Perfil**, busque **Asistentes conectados**, oprima **Desconectar** y luego **Sí, desconectar**.
- En la app: entre a la pestaña **Más**, abra **Mi perfil**, busque **Asistentes conectados** y oprima **Desconectar**.

Ahí ve cada asistente con su permiso, la fecha en que lo conectó y la última vez que se usó. Después puede borrar POS Ágil de la lista de conectores de Claude (menú de tres puntos, **Remove**).

## Si algo no funciona

- Claude no sabe nada de su negocio: revise en el botón **+**, **Connectors**, que POS Ágil esté activado en ese chat.
- Claude dice que con el permiso Consultar no puede registrar: desconéctelo en POS Ágil y conéctelo de nuevo con Operar.
- La página dice que el enlace venció: vuelva a Claude y oprima **Connect** otra vez.
- Claude le pide conectarse de nuevo: pasa si lo desconectó o si estuvo más de un mes sin usarlo. Repita el paso 2.

Lo que usted le pregunte a Claude sobre su negocio, incluidos los datos de sus clientes, llega a su cuenta de Claude. Conecte solo una cuenta que sea suya.
