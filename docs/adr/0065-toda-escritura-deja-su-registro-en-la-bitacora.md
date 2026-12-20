# Toda escritura deja su registro en la Bitácora

> **Fecha:** 2026-12-19 · **Estado:** Aceptada. En marcha en el spec #596: el dinero en #599, el catálogo y el negocio en #600, las exportaciones, los intentos de entrar y las invitaciones sin correo en #601; las pantallas en #602 y #603. Amplía [0019](./0019-la-auditoria-va-en-la-misma-transaccion.md).
> **Aplica a:** `@pos/core/audit`, todo caso de uso que escribe, las exportaciones a Excel y las pantallas de la Bitácora de la web y la app.

La Auditoría solo registraba algunas acciones: la venta normal, los abonos, los turnos, la caja y casi todo el catálogo no dejaban rastro, y el antes y el después estaban solo en algunos eventos. Eliab pidió una bitácora como la de Alfolí: quién, cuándo, qué hizo, sobre qué y qué cambió, de todo lo que pasa en el negocio.

## Decisión

- **Toda escritura del núcleo deja su registro en la misma transacción.** Una prueba recorre las escrituras y falla si una no declara su evento.
- **La única excepción** es lo que escribe Better Auth fuera de nuestra transacción (la entrada, la salida, los intentos fallidos y las invitaciones), que sigue con `auditSafely` como dice 0019.
- **Formato:** un código `<entidad>.<verbo>`, la entidad y su id, y el antes y el después. De un cambio, solo lo que cambió; de un alta o un borrado, todos sus datos. Un guardado sin cambios no deja registro.
- **Ids, no nombres ni correos.** El nombre se busca al leer. Lo ya escrito no se reescribe, y un código que no se conoce se lee «hizo un cambio».
- **Cada código declara su tema** (Ventas, Caja, Inventario, Compras, Gastos, Catálogo, Usuarios, Negocio) para filtrar.
- **Una secuencia propia da el orden real de escritura** y es el cursor de las páginas, porque varias filas de una transacción comparten la hora.
- **Exportar a Excel también escribe** (reporte y filtros), y el archivo se entrega solo si el registro se confirma.
- Solo la ve el propietario, en la web y en la app ([0030](./0030-el-administrador-no-ve-el-costo.md)).

## Opciones consideradas

- **Triggers en la base:** descartada. No saben quién actúa ni por qué canal, y no distinguen un guardado sin cambios.
- **Registrar solo las acciones sensibles**, como hasta ahora: descartada. Las acciones que faltaban eran justo las del dinero de todos los días.
- **Guardar nombres para no buscarlos al leer:** descartada. Guardaría datos personales en un registro que solo crece, y un renombre dejaría dos nombres para lo mismo.

## Consecuencias

- La pantalla «Auditoría» pasa a llamarse «Bitácora».
- Los registros viejos conservan su forma: la lectura acepta los dos formatos.
- Cada escritura nueva exige declarar su evento y su tema, o la prueba de cobertura falla.
- Exportar exige un registro previo: como el Excel se arma en el cliente, el cliente pide el registro y arma el archivo solo con su respuesta (#601).
