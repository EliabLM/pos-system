# POS Ágil

Punto de venta para negocios pequeños: cada organización vende desde una o más tiendas y controla su inventario y su dinero.

## Lenguaje

### Personas

**Propietario**:
Persona con potestad total sobre la organización y todas sus tiendas.
_Evitar_: dueño, administrador general, gerente

**Administrador**:
Persona que opera la caja de una tienda: abre y cierra turnos y registra las ventas. Está asignado a una sola tienda; una tienda puede tener varios.
_Evitar_: encargado, administrador de tienda, cajero

**Vendedor**:
Persona a quien se atribuye una venta. Puede no tener cuenta (lo crea el propietario) o tenerla: cada propietario y administrador tiene su vendedor propio, que la venta rápida usa por defecto y permite cambiar. La nueva venta exige elegir un vendedor activo de la organización. El vendedor ligado a una cuenta se desactiva al dar de baja su membresía y se reactiva al restaurarla; nunca se borra, para conservar el histórico.
_Evitar_: asesor, usuario vendedor

### Caja y turnos

**Caja**:
Punto de cobro físico dentro de una tienda. Una tienda puede tener varias.
_Evitar_: registradora, terminal, POS (para el punto de cobro)

**Turno**:
Periodo en que un solo administrador responde por una caja, desde la apertura hasta el cierre. Está **abierto**, **en cierre** o **cerrado**. Una caja tiene como máximo un turno sin cerrar a la vez, y toda venta pertenece a un turno.
_Evitar_: sesión de caja, jornada

**Apertura**:
Inicio de un turno: el responsable cuenta el efectivo de la caja y lo registra como base.

**Base**:
Efectivo con que arranca un turno, contado por el responsable en la apertura. Si no coincide con lo contado en el último cierre de esa caja, la diferencia queda anotada en la apertura.
_Evitar_: fondo, sencillo, caja menor

**Cierre**:
Fin de un turno: el responsable cuenta el efectivo sin ver el efectivo esperado (conteo ciego) y se hace el arqueo. El conteo queda fijo al registrarse: el turno pasa a «En cierre» y para terminar solo se agrega la nota. Un turno cerrado no se reabre ni se modifica.

**En cierre**:
Estado de un turno cuyo efectivo ya se contó y todavía no se ha cerrado. No admite ventas, abonos, ingresos ni retiros, ni anular una venta suya o con un cobro en él; solo cerrarlo. Sigue ocupando su caja y a su responsable.
_Evitar_: pendiente de cierre, precierre, bloqueado

**Cierre forzado**:
Cierre que hace el propietario de un turno ajeno que sigue sin cerrar. Si el turno está abierto, el propietario cuenta el efectivo; si está en cierre, no se recuenta: vale el conteo ya registrado y el propietario solo agrega la nota. No existe cierre sin conteo. Siempre queda marcado como forzado.

**Retiro**:
Salida de efectivo de la caja durante un turno que no es una venta ni una devolución (por ejemplo, llevar dinero a la caja fuerte). Lleva monto y motivo.
_Evitar_: gasto (es del propietario y no sale de la caja), egreso

**Ingreso**:
Entrada de efectivo a la caja durante un turno que no viene de un cobro (por ejemplo, cambio que trae el propietario). Lleva monto y motivo. «Ingreso» es solo de efectivo de caja: las unidades que suben el stock son una entrada de inventario.
_Evitar_: aporte, depósito

**Devolución**:
Salida de efectivo por anular una venta de un turno ya cerrado; se registra en el turno abierto donde se entrega el dinero.

**Responsable del turno**:
El administrador que abre el turno, registra sus ventas, lo cierra y responde por su descuadre.
_Evitar_: cajero (cuando se habla del turno)

**Arqueo**:
Comparación, al cerrar el turno, entre el efectivo esperado y el efectivo contado. Solo el efectivo se cuenta; los demás medios de pago aparecen como totales informativos.
_Evitar_: cuadre, conteo

**Efectivo esperado**:
El efectivo que debería haber en la caja al cerrar el turno según lo registrado en POS: base, más cobros en efectivo e ingresos, menos retiros y devoluciones. Un cobro cuenta en el turno donde entra el dinero, no en el de la venta.

**Descuadre**:
Diferencia entre el efectivo contado y el esperado: **sobrante** si es positiva, **faltante** si es negativa.
_Evitar_: diferencia de caja, desfase

### Ventas

**Venta a crédito**:
Venta que queda con saldo por cobrar: el cliente se lleva los productos y paga después. Exige cliente y fecha de vencimiento (también al enviarla a aprobación y en el asistente) y puede llevar un pago inicial. Las ventas a crédito anteriores a esta regla pueden no tener cliente: se siguen viendo, reciben abonos y se anulan, y una venta a crédito sin cliente que ya esperaba aprobación se aprueba como estaba. El crédito se expresa con el estado de la venta, no con un medio de pago: el medio «Crédito» ya no se acepta. Está **vencida** si pasó su fecha de vencimiento y aún tiene saldo.
_Evitar_: venta pendiente (reservado para la venta pendiente de aprobación), fiado

**Venta pendiente de aprobación**:
Venta que un administrador envía al propietario porque pide más unidades de las que hay en stock. Guarda sus productos y sus pagos propuestos, pero mientras espera no tiene número, no descuenta stock, no cobra nada ni cuenta en el efectivo del turno. Está **pendiente**, **aprobada** (se registra completa en el turno de quien la pidió), **rechazada** por el propietario o **cancelada** (la retira quien la pidió mientras espera, o su turno se cierra). No se edita: se retira y se envía otra.
_Evitar_: venta pendiente (a secas), venta en espera, solicitud de venta

**Ventas por aprobar**:
La bandeja del propietario con las ventas pendientes de aprobación de toda la organización. Desde ella las aprueba o las rechaza; solo él puede hacerlo.

**Aprobada sin stock**:
Marca de una venta sin stock que el propietario aprobó: una venta pendiente de aprobación, que queda registrada en el turno de quien la pidió (debe seguir abierto) y conserva la marca aunque al aprobar el stock ya alcanzara; o una venta propia a la que le faltaba stock y aprobó en el momento.

**Entrada automática por venta sin stock**:
Entrada de inventario que se crea al aprobar una venta sin stock (pendiente o del propio propietario), por cada producto, solo por las unidades que falten con el stock de ese momento; si alcanza, no se crea. Tiene ese motivo fijo, está ligada a su venta y no se edita ni se elimina.
_Evitar_: ingreso (es de efectivo), ajuste de stock

**Saldo por cobrar**:
Lo que falta por pagar de una venta a crédito o de un saldo inicial de cliente: su total menos sus pagos. El de un cliente es la suma de los suyos; no hay cuenta corriente aparte. Un saldo perdido ya no cuenta.
_Evitar_: deuda, cartera (para una sola venta), pendiente

**Abono**:
Pago sobre una venta a crédito o un saldo inicial de cliente. Nunca supera el saldo por cobrar y cuenta en el turno abierto de quien lo registra, aunque la venta sea de otro turno; el que completa el saldo deja la venta pagada. Se corrige o se borra solo mientras su turno siga abierto.
_Evitar_: cuota, pago parcial

**Abono repartido**:
Una sola entrega de un cliente que POS reparte entre lo que debe, primero lo que vence antes. Deja un abono en cada venta o saldo inicial, y cada uno se corrige o se borra por separado. En la cuenta del cliente cada uno lleva la marca «(repartido)» si vino de un reparto entre más de una venta o saldo inicial. Quien cobra ve el reparto antes de guardarlo; si cambió mientras tanto, no se guarda nada. Un administrador reparte solo entre lo de su tienda.
_Evitar_: pago repartido (es a un proveedor), abono global

**Anular**:
Dejar sin efecto una venta completa, con su motivo: sus productos vuelven al inventario y su efectivo deja de contar en los turnos abiertos o, si entró en un turno ya cerrado, sale como devolución. La venta no se borra: queda anulada. No hay anulación parcial. Es la única forma de cambiar a mano el estado de una venta: pasar a pagada solo se logra con abonos.
_Evitar_: cancelar (la web todavía lo dice en algunos textos), borrar, eliminar

### Inventario

**Compra**:
Pedido de mercancía a un proveedor, con sus productos, cantidades y costos. Está **pendiente**, **recibida** o **cancelada**. Solo una pendiente se puede recibir o cancelar; una recibida se deshace con una Salida o un Ajuste. La maneja solo el propietario.
_Evitar_: orden de compra, pedido

**Recepción**:
Llegada de la mercancía de una compra pendiente: la compra queda recibida y cada producto suma su cantidad al stock como una Entrada y su costo pasa a ser el costo promedio. Se recibe completa. Al recibirla se dice cómo se paga: pagada completa (se registra un pago por lo que falta después de los anticipos), o queda debiendo, con un pago inicial y un plan de pagos opcionales; sin decir nada, queda debiendo sin plan. Si los anticipos ya cubren el total, queda pagada sin pedir otro pago.
_Evitar_: ingreso de mercancía

**Costo promedio**:
Lo que le cuesta al negocio cada unidad de un producto. Al recibir una compra se mezcla lo que había con lo que llega, en proporción a las unidades: 10 a $1.000 y 10 a $1.400 dejan $1.200. Sin unidades, queda el costo de la compra. Solo lo cambia la Recepción o el propietario a mano; una Entrada, una Salida, un Ajuste o una anulación no lo tocan, y deshacer una compra no lo revierte.
_Evitar_: costo actual, último costo, costo de compra (es el de una línea de la compra)

**Costo de ventas**:
En Pérdidas y ganancias, lo que costó lo vendido en el periodo: cada producto vendido cuenta con el costo promedio que tenía al venderse, así que un periodo ya pasado no cambia cuando después cambia el costo.
_Evitar_: costo de lo vendido, costo (a secas)

**Movimiento de stock**:
Cambio en las unidades que hay de un producto en la organización; guarda cuántas había antes y cuántas quedaron. Es una **Entrada**, una **Salida** o un **Ajuste**.
_Evitar_: movimiento (a secas, que se confunde con los de efectivo de la caja)

**Entrada**:
Movimiento de stock que suma unidades: mercancía que llega, con compra o sin ella.
_Evitar_: ingreso (es de efectivo)

**Salida**:
Movimiento de stock que resta unidades: una venta, un daño, una pérdida o un consumo. No puede sacar más de lo que hay.
_Evitar_: retiro (es de efectivo), egreso

**Ajuste**:
Movimiento de stock que fija las unidades en la cantidad contada, aunque sea 0.
_Evitar_: corrección de stock

**Alerta de stock**:
Aviso de que un producto está en su stock mínimo o por debajo.
_Evitar_: faltante (es de efectivo)

**Precio bajo el costo**:
Un producto activo cuyo precio de venta es menor que su costo promedio (con costo mayor que 0): cada venta suya da pérdida. Solo lo ve el propietario; se quita solo al corregir el precio o el costo. Igual al costo no cuenta.
_Evitar_: margen negativo, pérdida (a secas)

### Cuentas por cobrar

**Cuentas por cobrar**:
Lo que los clientes le deben al negocio: la suma de los saldos por cobrar de sus ventas a crédito y de sus saldos iniciales, sin los saldos perdidos. El propietario ve todas las tiendas y el administrador, la suya. Lo **vencido** es el saldo cuya fecha de vencimiento ya pasó en Colombia; lo de **próximos 7 días** va desde hoy hasta siete días después, ambos incluidos. Se descarga en Excel (una fila por venta o saldo inicial con saldo y una fila **Total** que es la cifra de la pantalla); el administrador descarga solo su tienda.
El asistente también la consulta (`cuentas_por_cobrar`, con las mismas cifras y por tienda para el administrador; `detalle_cliente` suma los saldos iniciales); trae aparte lo perdido y lo recuperado, y `preparar_venta` avisa al fiar con los mismos montos y la misma frase de la web sin impedir confirmar; solo lee: no reparte abonos, no crea saldos iniciales ni marca ni deshace saldos perdidos.
_Evitar_: cartera, deudas, fiados

**Cuenta de un cliente**:
Lo que un cliente debe, venta por venta, y sus abonos: cada venta con saldo con su vencimiento, su total, lo abonado y lo que falta, y los abonos con fecha, medio de pago y venta. Su saldo es la suma de lo que falta y es la misma cifra de su fila en Cuentas por cobrar. El administrador ve solo la parte de su tienda. «Sin cliente» tiene la suya, y ahí cada venta se abona por separado porque pueden ser personas distintas.
_Evitar_: estado de cuenta, cuenta corriente (el saldo es de cada venta)

**Cobro por WhatsApp**:
Enlace que abre WhatsApp con el mensaje de cobro ya escrito para un cliente con saldo y celular válido; la persona lo revisa y lo envía, POS no envía nada. POS advierte, sin bloquear, fuera del horario de la Ley 2300 de 2023, en domingos y festivos de Colombia, y si ese día ya se abrió un mensaje para ese cliente. Guarda el día y quién lo abrió, nunca el texto ni si se envió.
_Evitar_: recordatorio, notificación (POS no envía)

**Saldo inicial de cliente**:
Lo que un cliente ya debía antes de que el negocio usara POS. Tiene tienda, monto y fecha de vencimiento, sin productos. No es una venta, no mueve el stock ni suma a la ganancia, pero sus abonos entran en el turno como los demás. Solo lo registra el propietario, y se edita o se borra mientras no tenga abonos. Un cliente con saldos iniciales no se borra, se desactiva.
_Evitar_: venta vieja, base (es de la caja), saldo inicial a secas (es el de un proveedor)

**Dar por perdido**:
Decisión del propietario, con su motivo, de no contar más con el saldo por cobrar de una venta a crédito o de un saldo inicial de cliente. Siempre es todo lo que falta. No devuelve el stock ni toca los abonos recibidos, y se puede deshacer.
_Evitar_: anular (devuelve el stock), castigar, condonar

**Saldo perdido**:
Saldo que se dio por perdido (el filtro «Perdidos» de Cuentas por cobrar lo lista con lo **perdido**, lo **recuperado** y lo que **sigue perdido**). No suma en Cuentas por cobrar, no está vencido ni sale en los avisos. En Pérdidas y ganancias, el de una venta resta el día en que se marcó; el de un saldo inicial de cliente no resta, porque nunca se contó como venta. Si el cliente paga después, su abono cuenta como **recuperado** el día en que se registra. La línea **Saldos perdidos** de Pérdidas y ganancias es lo recuperado menos lo dado por perdido en el período: deshacer la marca cuenta como recuperado, ese día, lo que seguía perdido, y una venta anulada deja de contar en todos los periodos. Puede salir a favor.
_Evitar_: pérdida (a secas), cuenta incobrable, cartera castigada

**Aviso al fiar**:
Aviso que sale al escoger un cliente en una venta a crédito si tiene algo vencido o perdido, con los montos. Nunca bloquea la venta; el administrador ve solo lo de su tienda.
_Evitar_: bloqueo de crédito, lista negra

**Recuperado**:
Lo que suman los abonos registrados después de dar un saldo por perdido. Entran en el turno de quien cobra como cualquier abono; lo que sigue perdido es lo perdido menos lo recuperado, y si llega a cero la venta queda pagada.
_Evitar_: cobro de cartera, reintegro

### Cuentas por pagar

**Cuentas por pagar**:
Lo que el negocio les debe a sus proveedores por mercancía: la suma de los saldos por pagar de sus compras recibidas y de sus saldos iniciales. Solo las ve y las maneja el propietario. El asistente las consulta (`cuentas_por_pagar`, con las mismas cifras de la pantalla) pero no registra pagos.
_Evitar_: deudas, préstamos (es la plata prestada al negocio), cartera

**Vencido y próximos 7 días**:
En Cuentas por pagar, lo **vencido** es la parte sin cubrir de las cuotas cuyo día ya terminó en Colombia; lo de **próximos 7 días**, lo que falta de las cuotas con vencimiento desde hoy hasta siete días después, ambos incluidos, sin lo vencido. Ninguna de las dos cifras incluye compras pendientes ni «Sin datos de pago». El Excel de Cuentas por pagar trae una fila por compra recibida o saldo inicial con saldo y una fila Total con las mismas cifras de la pantalla.

**Saldo por pagar**:
Lo que falta por pagar de una compra recibida o de un saldo inicial: su total menos sus pagos y sus rebajas. El de un proveedor es la suma de los suyos; no hay cuenta corriente aparte. Una compra pendiente no debe nada todavía.
_Evitar_: saldo por cobrar (es lo que deben los clientes), deuda

**Pago a proveedor**:
Plata que el propietario entrega por una compra o un saldo inicial, por todo el saldo o por una parte, con fecha, monto y medio de pago. Nunca supera el saldo. No pasa por la caja ni por un turno: si el efectivo salió del cajón, además se registra un Retiro.
_Evitar_: abono (es de un cliente), gasto, egreso

**Anticipo**:
Pago a proveedor sobre una compra pendiente. Al recibirla, ya está descontado del saldo por pagar.
_Evitar_: adelanto, saldo a favor

**Saldo inicial**:
Lo que el negocio ya le debía a un proveedor por mercancía que no se registró como compra en POS. Tiene monto y fecha, sin productos, y no mueve el stock. Se paga igual que una compra.
_Evitar_: base (es de la caja), compra vieja

**Sin datos de pago**:
Estado de una compra recibida antes de que POS llevara Cuentas por pagar. No suma a lo que se debe ni admite pagos hasta que el propietario la marca con **Todavía la debo**; desde ahí funciona como cualquier compra con saldo. La marca se deshace («Ya no la debo») mientras la compra no tenga pagos.
_Evitar_: compra sin pagar, compra vieja

**Plan de pagos**:
Acuerdo para pagar un saldo en cuotas: valor, frecuencia (semanal, quincenal o mensual) y primera fecha. Un vencimiento único es un plan de una sola cuota. Es opcional: sin plan, el saldo nunca está vencido.
_Evitar_: financiación, crédito

**Cuota**:
Cada parte de un plan de pagos, con su fecha. La última es lo que reste. Los pagos con fecha desde el día de la primera cuota cubren cuotas, primero la más vieja; los de antes bajan lo que reparten las cuotas. La cuota está **vencida** si su día terminó en Colombia y no se ha cubierto completa. Lo **vencido** de una compra es lo que les falta a sus cuotas vencidas.
_Evitar_: abono, pago (es la plata que se entrega)

**Pago repartido**:
Un solo pago a un proveedor que POS reparte entre lo que le debe: primero la cuota sin pagar más vieja, de cualquier compra; lo que no tiene plan va al final, por fecha. Deja un pago en cada compra o saldo inicial, y cada uno se edita o se borra por separado. El propietario ve el reparto antes de guardarlo; si cambió mientras tanto, no se guarda nada.
_Evitar_: abono global, cuenta corriente

**Rebaja del proveedor**:
Monto que el proveedor descuenta de lo que se le debe, con su motivo, por ejemplo por mercancía dañada. Baja el saldo por pagar, pero no es un pago ni una entrada de dinero, y no cambia el stock ni el costo promedio. Se registra sobre una compra recibida o un saldo inicial, con el día de hoy; con plan, cambian las últimas cuotas. Un saldo inicial con rebajas no se borra.
_Evitar_: devolución (es de efectivo), descuento

**Aviso de vencimientos**:
Correo que recibe el propietario a las 7:00 a. m. cuando una cuota vence en 3 días, vence hoy o venció ayer, y cada lunes mientras haya algo vencido. Trae todo lo vencido y lo de los próximos 7 días, con un bloque aparte para las cuotas de préstamos (una cuota diaria solo lo hace salir si ayer venció la más vieja sin cubrir y los lunes con algo vencido; si sale por otra razón, trae las diarias en una línea por préstamo). También trae lo **Por cobrar a clientes** y sale por eso cuando una venta a crédito venció ayer, y cada lunes mientras haya alguna vencida hace 90 días o menos. Es uno por propietario, negocio y día; solo sale a un correo confirmado, y cada propietario apaga el suyo en «Mi perfil», sección Avisos (viene encendido), o desde «Dejar de recibir este aviso», el enlace firmado del propio correo, que abre una página sin iniciar sesión y lo apaga con un botón.
_Evitar_: notificación (será la del celular), recordatorio, alerta

**Por cobrar a clientes**:
Bloque del Aviso de vencimientos con los saldos por cobrar vencidos, de ventas a crédito y saldos iniciales de cliente, y los que vencen en los próximos 7 días, de todas las tiendas, en una línea por cliente. Va después de lo que el negocio debe y nunca se resta de eso. Una venta con más de 90 días de vencida sigue sumando, pero no hace salir el aviso. Las ventas viejas sin cliente van juntas en «Sin cliente».
_Evitar_: cartera, cuentas por cobrar (es la pantalla), neto

**Recordatorio de confirmar el correo**:
Franja ámbar que el propietario ve en el Panel y junto al interruptor de «Mi perfil» cuando POS ya le envió el enlace para confirmar su correo y no lo ha abierto, con el correo al que salió y el botón «Reenviar». Se quita al confirmar o al apagar el aviso; sin llave de Resend no aparece. No es el Aviso de vencimientos.
_Evitar_: alerta, notificación

**Tope de correos al día**:
Máximo de correos que POS envía en un día, 80 por defecto (`EMAIL_DAILY_LIMIT`), para no agotar los 100 diarios que la cuenta de Resend comparte con Alfolí. Cuenta avisos y confirmaciones, también las de «Reenviar». Pasado el tope, ese día no sale ninguno más: primero salen los avisos con algo vencido, y quien pide «Reenviar» recibe que lo intente al día siguiente. Cuenta por día UTC, que es el de Resend.
_Evitar_: límite de envíos, cuota

**Correo confirmado**:
Correo de una cuenta cuyo dueño demostró que es suyo al abrir el enlace que POS le envió («Confirme su correo»). El enlace dura 7 días y solo sirve el último. No hace falta para entrar; sí para recibir el Aviso de vencimientos, que llega desde la mañana siguiente a confirmar.
_Evitar_: correo verificado, correo válido

**Correo frenado**:
Correo al que POS dejó de escribir porque Resend avisó que rebotó de forma permanente, que alguien marcó un aviso como spam o que no lo envió porque la dirección está en su lista de supresión. Un rebote temporal no lo frena. No salen avisos ni confirmaciones de la tarea y no gasta el Tope de correos al día. El propietario lo ve junto al interruptor de «Mi perfil», en la web y en la app, con «Intentar otra vez», que envía una confirmación nueva: al confirmarla vuelven los avisos. Es de la dirección, no del negocio.
_Evitar_: correo bloqueado, lista negra, correo inválido

### Gastos

**Gasto**:
Plata que el negocio paga por operar y que no es mercancía para vender: arriendo, servicios, nómina. Lo registra solo el propietario, con fecha, categoría, monto, medio de pago, tienda o todo el negocio, y nota. No pasa por la caja ni por un turno, y no se paga a crédito.
_Evitar_: egreso, retiro (es de efectivo de la caja), salida (es de stock)

**Gastos de operación**:
En Pérdidas y ganancias, la suma de los gastos del periodo por la fecha del gasto, repartida por categoría de gasto. La ganancia neta es la bruta menos estos gastos, los intereses y otros cobros de los préstamos y los saldos perdidos. La compra de mercancía no entra: su costo cuenta como costo de ventas al vender.
_Evitar_: gastos operativos

**Entradas y salidas de dinero**:
Reporte del propietario con todo el dinero que entró y salió del negocio en un periodo, por cualquier medio de pago. Las entradas son los cobros y los préstamos recibidos; las salidas, los gastos, los pagos a proveedores y los pagos de préstamos, cada uno en su fecha y en su línea. No es el arqueo de una caja: los retiros, los ingresos y las devoluciones no cuentan.
_Evitar_: flujo de caja (nombre anterior del reporte), egresos

**Categoría de gasto**:
Grupo con que el propietario ordena sus gastos (Arriendo, Servicios públicos, Nómina…). Es de la organización y su nombre es único en ella, sin distinguir mayúsculas. Cada negocio empieza con una lista inicial que el propietario edita: agrega, renombra (el nombre nuevo sale también en los gastos viejos), desactiva y activa. Una desactivada no se escoge al registrar, y sus gastos la conservan y siguen en la lista, el filtro y los reportes. Solo se borra la que no tiene gastos.
_Evitar_: categoría (a secas, que es de productos), rubro, concepto

### Préstamos

**Préstamo**:
Plata que un banco, un familiar u otra persona le presta al negocio y que hay que devolver. Es de todo el negocio, lo maneja solo el propietario y no pasa por la caja ni por un turno. Está pagado cuando su capital pendiente llega a cero. No tiene entrada de dinero si el negocio ya lo debía antes de usar POS o si la plata no pasó por él.
_Evitar_: deuda, crédito (es una venta), aporte (no se devuelve)

**Cuota de préstamo vencida**:
Cuota del plan de un préstamo cuyo día ya terminó en Colombia y no se cubrió completa. Sin plan, un préstamo nunca está vencido. «Próximos 7 días» va de hoy a siete días después, ambos incluidos, igual que en Cuentas por pagar; la cuota de hoy cuenta ahí y no como vencida.
_Evitar_: mora (es un cobro aparte, en «Intereses y otros cobros»)

**Prestamista**:
Quien le presta la plata al negocio. El asistente consulta los préstamos (`prestamos`, con las mismas cifras de la pantalla) pero no registra préstamos ni pagos.
_Evitar_: acreedor, proveedor

**Entrada del préstamo**:
La plata del préstamo que entró al negocio: su fecha, el medio de pago por el que llegó y cuánto llegó. Si llegó menos de lo prestado, la diferencia es **lo descontado**, que cuenta como intereses y otros cobros; lo que se debe sigue siendo todo el capital.
_Evitar_: desembolso, ingreso (es de un turno)

**Capital pendiente**:
Lo que falta por devolver de lo prestado, sin intereses: el capital menos la parte de capital de los pagos, los abonos a capital y las rebajas.
_Evitar_: saldo por pagar (es de una compra), deuda

**Intereses y otros cobros**:
La parte de un pago de préstamo que no baja el capital: intereses, seguros, mora o lo descontado al desembolsar. Es lo único de un préstamo que resta en Pérdidas y ganancias.
_Evitar_: gasto, costo financiero

**Excel de préstamos**:
Archivo que el propietario descarga con dos hojas: «Préstamos» (capital, capital pendiente, lo que falta con intereses, vencido, próxima cuota y estado, con una fila Total) y «Movimientos» (pagos, abonos a capital y rebajas, con el préstamo al que van, capital e intereses; las rebajas no suman al total pagado). Trae las mismas cifras de la pantalla y queda en la Bitácora.

**Pago de préstamo**:
Plata que el propietario entrega al prestamista por una o varias cuotas, o por una parte. Cubre primero la cuota más vieja y dice cuánto fue de capital y cuánto de intereses y otros cobros.
_Evitar_: abono (a secas, que es de un cliente), pago a proveedor

**Pagar todo**:
El pago de préstamo que lo cierra: el capital pendiente completo más los intereses y otros cobros que diga el prestamista (vacíos cuentan como $ 0). Propone el medio de pago del último pago o, si no hay, el de la entrada. Deja el préstamo pagado. Es un pago como los demás: se corrige o se borra igual, y entonces vuelve a quedar pendiente.
_Evitar_: liquidar, saldar

**Abono a capital**:
Pago extra que baja el capital pendiente sin cubrir ninguna cuota. Si el préstamo tiene plan, se define uno nuevo en el mismo momento; los pagos anteriores se quedan con el plan anterior. Borrarlo devuelve el plan anterior si el nuevo aún no tiene pagos.
_Evitar_: adelanto, pago de cuota

**Plan de cuotas**:
Acuerdo para devolver un préstamo. Es de **cuotas iguales**, cada una con capital e intereses, o de **solo intereses**, con el capital completo al final. La cuota es diaria (todos los días, con domingos y festivos), semanal, quincenal o mensual. Es opcional: sin plan, el préstamo nunca está vencido. Los pagos cubren las cuotas por orden, primero la más vieja; si las cuotas se acaban y queda capital, el préstamo sigue abierto.
_Evitar_: plan de pagos (es de una compra), amortización

**Rebaja del prestamista**:
Parte del capital que el prestamista perdona, con su motivo. Baja el capital pendiente y, con plan, pide el nuevo como el abono a capital, pero no es un pago ni una ganancia. Un préstamo con rebajas no se borra.
_Evitar_: descuento, condonación

**Soporte de pago**:
Foto que prueba un pago a proveedor o de un préstamo: el recibo firmado o la captura de la transferencia. Un préstamo también lleva los suyos, como el pagaré. Son hasta 3, opcionales, y solo los ve el propietario.
_Evitar_: comprobante, adjunto, evidencia

### Bitácora

**Bitácora**:
Lo que pasó en el negocio: cada cosa que alguien registró, cambió o borró, quién, cuándo, sobre qué y qué cambió (el antes y el después), además de cada exportación a Excel, la entrada, la salida y los intentos fallidos de entrar. Cada acción queda junto con su registro, o no queda ninguna de las dos, y lo registrado no se reescribe. Solo la ve el propietario, en la web y en la app.
_Evitar_: auditoría (nombre anterior de la pantalla), log, historial

**Canal**:
Desde dónde se hizo algo: la web, la app o el asistente. El de la web y el de la app se fija al iniciar sesión, según desde dónde se entra, y vale para todo lo que se haga con esa sesión; ninguna petición lo cambia. La Bitácora lo muestra en cada registro.
_Evitar_: origen, plataforma, dispositivo

### Más

**Inicio**:
La primera pestaña de la app, el equivalente del Panel de la web: los indicadores del día, la gráfica de ventas, los productos más vendidos, los cobros del día (el estado de las cajas del Panel) y las alertas de stock. El propietario elige la tienda; el administrador ve la suya.
_Evitar_: Portada, dashboard de la app

**Más**:
La sexta pestaña de la app (reemplaza a Perfil): una lista de secciones con lo que no cabe en las otras pestañas. Cada sección se muestra solo a los roles que la ven en la web; arriba la tarjeta de la persona, que abre Mi perfil (con los asistentes conectados), debajo el grupo Tu negocio, solo del propietario, con los Reportes, Gastos y la Bitácora, y al pie Cerrar sesión; compras, inventario, equipo y configuración llegan como secciones nuevas sin tocar las pestañas.
_Evitar_: Perfil (nombre anterior de la pestaña), menú

### Asistente

**Asistente**:
Aplicación de IA de una persona, como Claude, que consulta u opera su organización en su nombre con el alcance que esa persona aceptó: **Consultar** (solo lee) u **Operar** (también registra). Nunca supera lo que permite el rol de la persona: el de un administrador ve y opera solo su tienda.
_Evitar_: bot, agente, integración

**Conexión de asistente**:
Permiso que una persona da a un asistente sobre una organización, revocable. Se crea al aceptar en la página de consentimiento de la API; quien pertenece a varias organizaciones elige una al conectar. Rechazar no deja conexión, y una conexión borrada deja de servir de inmediato, aunque el asistente tenga un token vigente. Cada persona ve las suyas en **Asistentes conectados** (Perfil) y las desconecta; dar de baja su membresía revoca las de esa organización.
_Evitar_: integración, sesión del asistente

**Vista previa** (del asistente):
Resumen de una venta, un abono, una apertura de turno, un ingreso, un retiro, la decisión del propietario sobre una venta pendiente de aprobación o la recepción de una compra (que dice cuánto va a quedar debiendo al proveedor, ya descontados los anticipos), que el asistente preparó y todavía no se registró. Trae una **clave de confirmación**: con ella, y solo con ella, el asistente la registra si la persona acepta. La clave vence a los 10 minutos, sirve solo a la persona y la conexión que la prepararon, y confirmarla dos veces no registra dos veces. Si el precio o el stock cambiaron desde la vista previa, no se registra y se prepara de nuevo.
_Evitar_: borrador, cotización, token
