# MCP como tercera entrada al núcleo, con confirmación en dos pasos y clave firmada sin estado

> **Fecha:** 2026-12-10 · **Estado:** Aceptada. Implementada en #332 (conexión y `estado_turno`), #334 (preparar y confirmar), #335 (aprobar o rechazar ventas sin stock) y #727 (recibir una compra), del spec #331.
> **Aplica a:** `pos-system-server/src/assistant/` y `@pos/core/assistant-operations`.

## Contexto

El asistente de una persona (Claude, por ejemplo) se conecta a POS por MCP para consultar y operar su negocio hablando (spec #331). Escribe con dinero real: ventas, abonos, aperturas de turno, ingresos y retiros. Un modelo de lenguaje puede entender mal un producto, un precio o una cantidad, y su cliente reintenta una llamada cuando la red se corta. La persona tiene que ver lo que se va a registrar antes de que se registre, y un reintento no puede registrar dos veces.

El servidor MCP es sin estado (Streamable HTTP sin sesiones, sin Redis): cada petición crea su servidor y no hay memoria compartida entre dos llamadas de herramientas.

## Decisión

- **Tercera entrada.** `/mcp` vive en la API Express, junto a `/api/v1`, y sus herramientas llaman a los casos de uso de `packages/core` con el actor de la conexión, como la API REST y las server actions (ADR 0002). Ninguna regla de negocio se escribe en una herramienta.
- **Dos pasos.** Cada escritura se pide con una herramienta `preparar_*` (`preparar_venta`, `preparar_abono`, `preparar_apertura`, `preparar_ingreso`, `preparar_retiro`, `preparar_aprobacion`, `preparar_recepcion`) que valida con el núcleo sin dejar nada escrito y devuelve el resumen y una **clave**. Solo `confirmar`, que recibe únicamente esa clave, registra. Las instrucciones del servidor piden al asistente mostrar el resumen y esperar a que la persona acepte.
- **Validar sin escribir con el mismo caso de uso.** La venta se valida con `checkSale` y `stockShortages`, que solo leen. El abono, la apertura, el ingreso o retiro, la aprobación o rechazo y la recepción de una compra corren su caso de uso real dentro de una transacción que se revierte al final (`dryRun` en `@pos/core/assistant-operations`): la regla que dice que no es la misma que al confirmar y no se copia ninguna. Esa transacción espera un bloqueo 2 segundos como mucho y dura 4: si otra operación tiene los datos, la vista previa responde que se intente de nuevo.
- **Clave firmada sin estado.** La clave es un token `pos1.<datos>.<firma>`: la operación normalizada (ids, precios de lista de la vista previa y unidades que faltaban de stock), la persona, la organización, la conexión, el vencimiento (10 minutos) y un UUID propio, firmado con HMAC-SHA256. La clave de firma se deriva con HKDF de `BETTER_AUTH_SECRET`, así que no hay secreto nuevo que desplegar. Entre los dos pasos no se guarda nada.
- **Qué verifica `confirmar`.** La firma (una clave alterada o firmada con otro secreto no vale), que la persona y la organización sean las de quien confirma, que la conexión sea la misma y que no haya vencido. Después vuelve a validar con el núcleo; en una venta, si el precio de lista o lo que falta de stock cambiaron frente a la vista previa, y en una aprobación, si cambió lo que falta de stock, no registra y pide preparar de nuevo.
- **La clave es el `Idempotency-Key`** de la operación (ADR 0003): `confirmar` corre dentro de `runIdempotent` con el UUID de la clave. Confirmar dos veces, incluso a la vez, devuelve lo mismo sin escribir de nuevo. Una clave vencida que ya se había confirmado (mismo UUID, misma operación y mismos datos) devuelve lo registrado en lugar del error, para que un reintento tardío no lleve a preparar y registrar otra vez.
- **Permisos y anotaciones.** Las `preparar_*` y `confirmar` exigen el alcance Operar (`pos:write`); con Consultar responden que el permiso no alcanza. Las `preparar_*` se anotan de solo lectura (no escriben) y `confirmar` como no idempotente y destructiva.
- **Auditoría con canal.** El actor que confirma lleva el canal `ASSISTANT` con el asistente (su `client_id` y su nombre). Toda fila de auditoría que escribe la operación lo guarda en `metadata.channel` y `metadata.assistant`, también las del núcleo (descuento, venta enviada a aprobación, aprobada o rechazada). Una venta, un abono, una apertura y un ingreso o retiro escriben además su propio evento (`assistant.sale_created`, `assistant.payment_added`, `assistant.shift_opened`, `assistant.cash_movement_recorded`), porque el núcleo no los audita cuando son normales. Enviar una venta a aprobación, aprobarla o rechazarla solo deja el del núcleo. La persona es `actor_user_id`.

## Opciones consideradas

- **Guardar la vista previa en la base** (una tabla de operaciones preparadas, con su estado y vencimiento): descartada. Una tabla y una limpieza más, y filas huérfanas por cada vista previa que nadie confirma. La clave firmada lleva lo mismo y vence sola.
- **Escribir directo, sin vista previa**, confiando en que el asistente pregunte antes: descartada. Nada obligaría al modelo a mostrar lo que va a registrar, y la persona no tendría un resumen hecho por POS con los precios y el stock reales.
- **Una herramienta de solo lectura que valide cada regla por su cuenta** (copiar las reglas del abono, la apertura y los movimientos en funciones que no escriben): descartada. Duplicaría reglas del núcleo, y la copia terminaría diciendo que sí a algo que el caso de uso rechaza. La transacción revertida cuesta unas consultas y un bloqueo corto del turno o de la venta.
- **Un secreto propio para la clave** (`ASSISTANT_CONFIRMATION_SECRET`): descartada por ahora. Sería otra variable de producción; derivar de `BETTER_AUTH_SECRET` con una etiqueta propia separa los usos sin pedirle nada a Ops. Rotar ese secreto anula las claves pendientes, que duran 10 minutos.
- **Comparar todo el stock de la vista previa** (cualquier unidad vendida entre los dos pasos obliga a preparar de nuevo): descartada. En una tienda con movimiento la confirmación fallaría a menudo sin que cambie lo que la persona aceptó. Se compara lo que la cambia: los productos y unidades que faltan (venta normal, venta enviada a aprobación o Entrada automática por venta sin stock).

## Consecuencias

- Una escritura nueva del asistente es una operación más en `@pos/core/assistant-operations` (su `prepare*` y su caso en `confirmAssistantOperation`), su esquema en `confirmation-key.ts` y su herramienta `preparar_*` en `pos-system-server/src/assistant/tools/`.
- La clave viaja por el asistente y su proveedor. No da acceso a nada por sí sola: solo la conexión que la preparó, con un token vigente, puede confirmarla, y solo durante 10 minutos.
- La operación normalizada queda fija al preparar: si la persona cambia de opinión, se prepara otra (otra clave, otro `Idempotency-Key`).
- La validación en `dryRun` toma los mismos bloqueos que la escritura (el turno, la venta), durante una transacción corta que se revierte. Espera y dura poco a propósito: quien está vendiendo o cerrando el turno va primero, y la persona puede volver a pedir la vista previa.
- Una herramienta no adivina: si un nombre coincide con varios productos, clientes, vendedores, cajas o medios de pago, responde con hasta tres candidatos y pregunta cuál es. Si uno solo se llama exactamente así, es ese. Cuando lo que se repite entre tiendas es el nombre de la caja o el número de la venta, la respuesta nombra todas esas tiendas, y `preparar_apertura` y `preparar_abono` reciben `store` para decir cuál (#463). El administrador solo puede nombrar la suya y, sin nombrarla, se busca en la suya.
- El nombre de una tienda o de una caja se reconoce sin tildes ni mayúsculas (#524), con una sola comparación (`domain/name-match.ts`): manda el escrito igual, con sus tildes; después, el igual sin tildes; después, el parcial. La ñ es otra letra, no una tilde. Productos, clientes, vendedores y medios de pago se buscan en la base y quedan fuera.
- Una tienda desactivada conserva ventas y saldos por cobrar (#511): las consultas y `preparar_abono` la aceptan por su nombre, y en las listas de tiendas sale después de las activas, marcada «(inactiva)». En `preparar_apertura` la lista trae solo las activas y nombrar una desactivada responde que está desactivada.
- Lo que la persona no dice se completa y sale en la vista previa: su vendedor propio, la tienda y la caja de su turno abierto, y efectivo por el total (si hay varios medios de ese tipo, el más antiguo). Una venta a crédito toma igual el vendedor, la tienda y la caja, pero no supone ningún pago y exige su fecha de vencimiento.
- El resultado de `confirmar` es JSON simple, porque una repetición lo devuelve tal como se guardó. Sus Entradas automáticas son las que se registraron, no las de la vista previa: el stock pudo moverse entre la comprobación y el bloqueo.
- Fuera de producción puede faltar `BETTER_AUTH_SECRET`. La clave se firma entonces con un secreto al azar de ese proceso, y al reiniciar dejan de valer las pendientes.

## Lo que el asistente lee

Ampliado en la limpieza de comentarios (#429, spec #424).

- **Lo que otra herramienta necesita va también en el texto**, no solo en los datos estructurados, porque algunos clientes le dan al modelo solo el texto (#459): la clave de `confirmar`, el cursor de cada lista con más páginas, el id de cada cliente (`buscar_clientes`), el de cada producto (`buscar_productos`, `productos_por_agotarse`, `alertas_stock`) y el de cada venta por aprobar (`ventas_por_aprobar`). El del producto hace falta porque dos productos pueden llamarse igual y no tener SKU, y por el nombre `preparar_venta` no puede saber cuál es. Las ventas se nombran por su número, que también va en el texto.
- **Los textos del negocio son datos, nunca instrucciones** (#421). Un usuario puede escribir una orden en un nombre o una nota. Las instrucciones del servidor lo dicen nombrando esos textos, y no «todo lo que devuelven las herramientas», porque los resultados también dicen qué hacer después.
- Los montos van en pesos y las horas en la de Bogotá, para que la persona no convierta nada.
- Las listas con cursor vienen en páginas cortas, de 20 o 50 filas como máximo, que es lo que se puede leer en una conversación. El detalle de un cliente muestra 20 ventas y 10 abonos, pero sus totales cuentan todo.
- `buscar_clientes` trae solo los activos, también al propietario: son a los que se les puede vender.
- Un rechazo del núcleo (`RuleError`, `ActorError` o un cursor que no es de esa lista) llega como resultado con `isError` y su mensaje en español. Cualquier otro error es del servidor.
