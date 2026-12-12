# Una persona pertenece a una sola organización

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #20, #355, #357, #402, #408 y #411; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `users.ts`, `organizations.ts` y `membership-rules.ts` en `packages/core/src/adapters/prisma/`, y `auth.ts` y `member-guard.ts` en `packages/core/src/adapters/auth/`.

La interfaz no tiene cómo cambiar de organización (#20). Por eso nadie acepta una invitación ni crea un negocio si ya tiene una membresía sin borrar, aunque esté suspendida.

La base sí admite varias membresías por persona, y el código las soporta donde puede encontrarlas: una sesión nueva empieza en la membresía activa más antigua, y al conectar un asistente se elige la organización.

## La identidad es global

El nombre, el correo, la foto, la contraseña, el interruptor de activo y la baja están en `users`, no en la membresía. Si la persona también está en otra organización, cambiarlos desde Usuarios los cambiaría allá, así que se rechaza con un conflicto. El rol y la tienda sí son de cada membresía.

Esa comprobación usa `systemDb`: con RLS, el propietario no ve las membresías de otras organizaciones.

## Dos cosas a la vez

Aceptar una invitación, crear la organización y dar de baja bloquean la fila de la persona (`FOR UPDATE`). Con el bloqueo tomado, las dos primeras comprueban que la persona no esté dada de baja, y la baja comprueba que no haya entrado en otra organización. Lo que se miró antes del bloqueo puede haber cambiado.

Hay comprobaciones que no están protegidas así. Al aceptar una invitación, que la persona no tenga otra membresía se mira antes del bloqueo y no se repite. Al dar de baja, las ventas y los movimientos de stock también se cuentan antes y no se vuelven a contar. Las dos están en [#452](https://github.com/EliabLM/pos-system/issues/452). Editar, desactivar o restaurar a una persona mira sus otras organizaciones sin tomar ningún bloqueo.
