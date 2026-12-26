# Un préstamo separa el capital de los intereses

> **Fecha:** 2026-12-25 · **Estado:** Aceptada; en marcha desde #828 (registrar y ver los préstamos), con los pagos (#829), el plan de cuotas iguales (#830), el de solo intereses (#831) y el abono a capital con la rebaja del prestamista (#832), spec #820.
> **Aplica a:** préstamos, el cálculo de cuotas, Entradas y salidas de dinero, Pérdidas y ganancias y el Aviso de vencimientos.

POS no tenía dónde anotar la plata que le prestan al negocio. Un pago hecho con ella salía en el reporte sin la entrada del préstamo ([0070](./0070-el-saldo-por-pagar-es-de-cada-compra-y-no-pasa-por-la-caja.md)), y los intereses no restaban de la ganancia. En el grill del 25-dic con Eliab se decidió cómo registrarla. Los casos van desde un banco hasta un prestamista que cobra a diario con el 10 % mensual.

## Decisión

- **Cada pago guarda cuánto fue de intereses y otros cobros; el resto es capital.** POS lo propone repartiendo los intereses por igual entre las cuotas, y el propietario lo corrige con su extracto.
- **Lo que se debe es el capital.** Lo que falta con intereses se muestra aparte. El préstamo queda pagado cuando el capital llega a cero.
- **En Pérdidas y ganancias solo restan los intereses y otros cobros**, en la fecha en que se pagan. En Entradas y salidas de dinero, el préstamo recibido es una entrada y cada pago completo es una salida.
- **Un préstamo puede no tener entrada**, si es anterior a POS o si la plata no pasó por el negocio.
- **La tasa solo ayuda a calcular la cuota.** Es mensual y simple, sobre el capital inicial. Lo que vale es la cuota guardada.
- **El Aviso de vencimientos lleva las cuotas de préstamos en el mismo correo, en un bloque aparte** (#836). Las semanales, quincenales y mensuales siguen sus reglas; una diaria solo lo hace salir si ayer venció la cuota sin cubrir más vieja y los lunes con algo vencido, y si sale por otra razón trae las diarias en una línea por préstamo. Las cifras son las del Panel.
- **Un abono a capital no cubre cuotas y pide el plan nuevo.** Cuántas cuotas quedan y de qué valor lo decide quien prestó. Una **rebaja del prestamista** baja el capital igual, pero no es un pago ni una ganancia.
- **Cada abono o rebaja empieza una versión del plan** (#832). Guarda el plan que reemplazó, y los pagos anteriores se quedan con ese plan: no cubren cuotas del nuevo. Borrar el abono o la rebaja devuelve el plan anterior si el nuevo no tiene pagos y el anterior alcanza para el capital que vuelve a deberse; si no, pide el plan que queda.
- **El asistente solo consulta los préstamos** (#838): una herramienta de solo lectura, solo del propietario, con las cifras de la pantalla. No registra préstamos ni pagos y no entrega soportes.
- **La cuota diaria cuenta todos los días**, con domingos y festivos.
- **Solo lo maneja el propietario, y no toca la caja, el turno ni el arqueo**, igual que un gasto ([0063](./0063-un-gasto-es-del-propietario-y-no-pasa-por-la-caja.md)).

## Opciones consideradas

- **Calcular los intereses con la tasa, sobre el saldo:** descartada. Rara vez coincide con el banco, por los seguros y los días exactos, y no es como cobra un prestamista.
- **No separar los intereses:** descartada. O la ganancia los ignora, o devolver el capital parece una pérdida.
- **Registrar los pagos como gastos:** descartada. Devolver el capital no es un gasto, y no habría un saldo que seguir.
- **Usar Cuentas por pagar, con el prestamista como proveedor:** descartada. Una compra no tiene intereses ni entrada de dinero, y las cifras de mercancía se mezclarían con las de préstamos.
- **Avisar por correo cada cuota diaria:** descartada. Un correo diario se deja de leer.
- **Guardar el plan nuevo sin versión, y que todos los pagos cubran sus cuotas:** descartada. Los pagos del plan viejo darían por pagadas cuotas del nuevo.
- **Una tabla de versiones del plan:** descartada. Basta un número de versión en el préstamo y en cada pago, abono o rebaja, más la copia del plan que reemplazó.

## Consecuencias

- El reparto propuesto no es el del banco, que cobra más intereses al comienzo. Si el propietario no lo corrige, la ganancia de cada mes queda aproximada, aunque el total de intereses al final sea el mismo.
- Si el propietario paga con efectivo del cajón y no registra el Retiro, el arqueo da faltante.
- Al filtrar un reporte por tienda no entran los préstamos. Una nota lo dice.
- POS registra la tasa que se escriba, aunque pase del límite legal.
- Un préstamo con rebajas no se borra, igual que uno con pagos.
