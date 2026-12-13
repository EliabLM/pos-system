# Una persona pertenece a una sola organización

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #20, #355, #357, #402, #408 y #411; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `users.ts`, `organizations.ts` y `membership-rules.ts` en `packages/core/src/adapters/prisma/`, y `auth.ts` y `member-guard.ts` en `packages/core/src/adapters/auth/`.

La interfaz no tiene cómo cambiar de organización (#20). Por eso nadie acepta una invitación ni crea un negocio si ya tiene una membresía sin borrar, aunque esté suspendida.

La base sí admite varias membresías por persona, y el código las soporta donde puede encontrarlas: una sesión nueva empieza en la membresía activa más antigua, y al conectar un asistente se elige la organización.

## La identidad es global

El nombre, el correo, la foto, la contraseña, el interruptor de activo y la baja están en `users`, no en la membresía. Si la persona también está en otra organización, cambiarlos desde Usuarios los cambiaría allá, así que se rechaza con un conflicto. El rol y la tienda sí son de cada membresía.

Esa comprobación usa `systemDb`: con RLS, el propietario no ve las membresías de otras organizaciones.

## Dos cosas a la vez

Aceptar una invitación, crear la organización y dar de baja bloquean la fila de la persona (`FOR UPDATE`) y comprueban sus reglas con el bloqueo tomado. Gana la primera y la otra se rechaza con un mensaje:

- aceptar y crear comprueban que la persona no esté dada de baja ni tenga otra membresía sin borrar;
- la baja comprueba que no haya entrado en otra organización, que no sea propietaria y que no tenga ventas, movimientos ni un turno sin cerrar ([0026](./0026-la-baja-conserva-el-historial.md)).

Al aceptar, la membresía se mira también antes del bloqueo, para responder pronto. Lo que se miró antes puede haber cambiado: decide la comprobación de dentro.

`withMembershipRules` abre esa transacción con `systemDb` y no con el cliente extendido que recibe Better Auth. Con el extendido cada consulta va en su propia transacción ([0016](./0016-el-actor-abre-el-aislamiento.md)) y el bloqueo se suelta antes de crear la membresía.

Editar, desactivar o restaurar a una persona mira sus otras organizaciones sin tomar ningún bloqueo.
