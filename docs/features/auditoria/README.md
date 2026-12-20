# Auditoría de eventos sensibles

Desde #27, las acciones sensibles dejan una fila en `audit_logs` con quién la hizo, en qué organización y los datos clave. El propietario las consulta en **Auditoría** (`/dashboard/audit`) o por la API, solo las de su organización. El administrador no tiene acceso.

## Eventos

El nombre del evento va en `metadata.event`; `action` usa el valor más cercano del enum `audit_action`.

| Evento | Cuándo | Datos clave |
| --- | --- | --- |
| `auth.login` | Se crea una sesión (ingreso o registro) | IP y navegador |
| `auth.logout` | El usuario cierra sesión (no cuando la sesión vence) | IP y navegador |
| `invitation.created` | El propietario invita un correo | correo, rol, tienda |
| `invitation.cancelled` | El propietario revoca la invitación, o invita otra vez el mismo correo y la anterior queda cancelada (#402) | correo, rol, tienda |
| `invitation.accepted` | El invitado acepta | correo, rol, quién invitó |
| `user.role_changed` | Cambia el rol de un miembro | rol anterior y nuevo |
| `user.password_changed` | El propietario cambia la contraseña de un usuario (cierra sus sesiones y desconecta sus asistentes) | número de sesiones cerradas y de asistentes desconectados; nunca la contraseña |
| `user.removed` | El propietario da de baja a una persona (#402) | rol y tienda que tenía |
| `user.restored` | El propietario restaura a una persona dada de baja (#402), por la API | rol y tienda con que vuelve |
| `sale.cancelled` | Se anula una venta | número, total, estado anterior, motivo |
| `sale.discount_applied` | El propietario vende por debajo del precio de lista | precio de lista, precio aplicado, cantidad |
| `sale.price_raised` | El propietario vende por encima del precio de lista (#335) | precio de lista, precio aplicado, cantidad |
| `stock.adjusted` | Ajuste manual: desde el producto, un movimiento nuevo o el borrado de uno | stock anterior y nuevo, tipo, motivo |
| `purchase.received` | Se recibe una compra (#394) | número de compra, total y, en `costChanges`, el costo promedio anterior y el nuevo de cada producto cuyo costo cambió (#598); si ninguno cambió, no lleva `costChanges`. La descripción los muestra con el nombre del producto |
| `purchase.cancelled` | Se cancela una compra pendiente (#394) | número de compra, total, motivo |
| `product.price_changed` | Cambia el precio de venta o el costo de un producto | precios anteriores y nuevos |
| `expense.created` | El propietario registra un gasto (#579) | fecha, monto, categoría, medio de pago, tienda, nota |
| `expense.updated` | El propietario corrige un gasto (#574); si no cambia nada, no se audita | solo los campos que cambiaron, con su valor anterior y el nuevo |
| `expense_category.created` | El propietario agrega una categoría de gasto (#576) | nombre |
| `expense_category.updated` | Renombra, desactiva o activa una categoría de gasto (#576); si no cambia nada, no se audita | solo lo que cambió (nombre, activa), antes y después |
| `expense_category.deleted` | Borra una categoría de gasto sin gastos (#576), borrado lógico | nombre y si estaba activa |
| `expense.deleted` | El propietario borra un gasto (#574), borrado lógico | cómo estaba: fecha, monto, categoría, medio de pago, tienda, nota |

Las ventas, compras y anulaciones que mueven inventario no generan `stock.adjusted`: ya quedan en `stock_movements`.

## Canal

Cada fila dice en `metadata.channel` desde dónde se hizo (#358):

| Canal | Cuándo |
| --- | --- |
| `WEB` | Con una sesión de la web |
| `APP` | Con una sesión de la API (hoy, la app). Cuando la web pase a la API (spec 7) tendrá que identificarse para no quedar como `APP` |
| `ASSISTANT` | Un asistente por MCP; lleva además `metadata.assistant` (`clientId` y nombre) |

Las filas anteriores a #358 que no vienen de un asistente no tienen canal (`null`): no se puede saber si fueron de la web o de la app.

La pantalla solo señala el asistente: **Canal: Asistente** con el nombre y el dominio del `clientId`. El nombre lo elige el asistente; el dominio dice de dónde viene (#335).

## Consulta por la API

`GET /api/v1/audit-logs`, solo el propietario (403 al administrador). Del evento más reciente al más antiguo, por cursor (`cursor`, `limit`), con filtros opcionales:

| Filtro | Qué deja |
| --- | --- |
| `event` | Solo esa acción, como `sale.cancelled` |
| `userId` | Solo lo que hizo esa persona |
| `from`, `to` | Entre esos días, incluidos (`AAAA-MM-DD`, hora de Colombia) |

Cada entrada trae `createdAt`, `event`, `eventLabel`, `description`, `user`, `channel` y `assistant`. No salen los valores guardados ni el id del objeto afectado (el de una invitación es el secreto de su enlace).

## Cómo se escribe

`audit(db, actor, evento, datos)` en `packages/core/src/adapters/prisma/audit.ts` (`@pos/core/audit`).

- En los cambios propios de la app se llama con el cliente de la transacción: si la auditoría falla, el cambio no se guarda.
- En sesiones e invitaciones, que escribe Better Auth, se usa `auditSafely`: un fallo se registra en el log y no tumba el ingreso ni la invitación.

Una acción sensible nueva debe llamar a `audit` y tener su caso en `src/actions/audit/audit-events.db.test.ts`. Su nombre y su descripción en español van en `packages/core/src/adapters/prisma/audit-descriptions.ts`, que usan la web y la API (`@pos/core/audit-queries`).

## Consulta en la base de datos

Para soporte, con el id de la organización:

```sql
SELECT a.created_at, u.name AS usuario, a.metadata->>'event' AS evento,
       a.target_type, a.target_id, a.old_values, a.new_values
FROM audit_logs a
LEFT JOIN users u ON u.id = a.actor_user_id
WHERE a.organization_id = '<organization_id>'
ORDER BY a.created_at DESC
LIMIT 100;
```

## Fuera de alcance

Exportación y política de retención. Tampoco se registran los intentos de ingreso fallidos.
