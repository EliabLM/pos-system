# Un saldo perdido no cambia los meses anteriores

> **Fecha:** 2026-12-27 · **Estado:** Aceptada (spec #894; la marca se guarda desde #911).
> **Aplica a:** ventas a crédito, saldos iniciales de clientes, Cuentas por cobrar, Pérdidas y ganancias y el Aviso de vencimientos.

Una venta a crédito cuenta como ingreso el día en que se vende. Si el cliente nunca paga, anularla devolvía al stock mercancía que no volvió, y dejarla la mantenía vencida para siempre. En el grill del 27-dic con Eliab se decidió cómo darla por perdida.

## Decisión

- **La pérdida resta el día en que se marca**, en la línea "Saldos perdidos" de Pérdidas y ganancias. El mes de la venta no cambia.
- **Lo que se recupera suma en esa misma línea** el día en que se registra el abono (`created_at`), y deshacer la marca cuenta como recuperado, el día en que se deshace, lo que seguía perdido.
- **Se guarda el hecho, no los montos.** Lo perdido y lo recuperado se calculan con los abonos ([0015](./0015-una-cifra-se-calcula-en-un-solo-lugar.md)), para que corregir un abono no deje cifras viejas.
- **La venta sigue a crédito, sin un estado nuevo.** La marca vigente la saca de lo vencido y de lo que se debe.
- **Un saldo inicial perdido no resta**, porque POS nunca lo contó como ingreso ([0074](./0074-el-saldo-inicial-de-un-cliente-no-es-una-venta.md)).
- **Solo el propietario la marca y la deshace.** Quien cobra podría quedarse con el efectivo y dar el saldo por perdido. En cambio, un administrador sí puede recibir el abono de un saldo perdido, para que esa plata quede registrada.

## Opciones consideradas

- **Corregir el mes de la venta:** descartada. Cambiaría un periodo que el propietario ya revisó.
- **Registrarla como un gasto:** descartada. Saldría en Entradas y salidas de dinero sin que se moviera plata.
- **Un estado nuevo de la venta:** descartada. El estado se calcula con lo cobrado ([0012](./0012-el-credito-es-estado-de-la-venta.md)), y un abono posterior o deshacer tendrían que recordar el anterior.
- **Permitir perder solo una parte:** descartada. Es una rebaja al cliente, otra función.

## Consecuencias

- "Saldos perdidos" puede salir a favor en un mes en que se recupera más de lo que se pierde.
- Anular una venta con saldo perdido sí quita la pérdida del mes en que se marcó, igual que la venta anulada deja de contar en el suyo.
- Un abono a un saldo perdido no puede tener una fecha anterior al día en que se marcó.
- Desde #913, un abono a un saldo perdido entra como cualquier otro, en el turno abierto de quien cobra, y cuenta como recuperado. Pagar todo deja la venta pagada y la marca sigue, para saber que se recuperó.
- **Qué abono es recuperado** lo decide el momento en que se registró (`created_at`) frente al de la marca, no su fecha de pago: un abono anotado después de marcar es recuperado; los de antes fijan lo perdido. Así lo perdido es lo que faltaba al marcar con los abonos anteriores como están hoy (corregir o borrar uno con su turno abierto lo ajusta) y lo que sigue perdido es lo perdido menos lo recuperado. Las tres cifras salen de `@pos/core/write-off-figures`, la misma función para el detalle y para Pérdidas y ganancias (#914). Se descartó comparar la fecha de pago, porque se puede corregir y un abono anotado el mismo día pero antes de marcar quedaría como recuperado.
- **En Pérdidas y ganancias (#914)** cada marca, también una ya deshecha, deja movimientos por día (`writeOffMovements`): lo perdido el día de la marca, cada abono recuperado el día en que se registró y lo que seguía perdido el día en que se deshizo. Las marcas de una venta anulada o borrada no cuentan en ningún periodo.
