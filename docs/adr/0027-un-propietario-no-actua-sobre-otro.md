# Un propietario no actúa sobre otro propietario

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #89, #183, #193, #402 y #410; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `updateMember`, `setMemberActive` y `removeMember` de `packages/core/src/adapters/prisma/users.ts`.

Una organización puede tener varios propietarios. Ninguno le quita a otro el rol, lo desactiva ni lo da de baja. Dos cambios que parecen inocentes entran en la misma regla:

- **El correo.** Es con lo que el otro inicia sesión: cambiarlo lo deja fuera.
- **La contraseña.** Cambiarla cierra sus sesiones, así que equivale a quitarle la cuenta. Desde Usuarios tampoco se cambia la propia.

Sí puede cambiarle el nombre, la foto y la tienda. Cuenta como propietario quien tenga ese rol en cualquier estado de la membresía, también invitada, suspendida o borrada.

Un propietario tampoco se quita a sí mismo el rol, se desactiva ni se da de baja.

## Un administrador siempre tiene tienda

Editar a un administrador no puede dejarlo sin tienda (#410): solo trabaja en la suya. Un propietario sí puede no tener una. Varios administradores pueden compartir tienda (#89).

La regla rechaza quitar la tienda. No corrige a un administrador que ya estaba sin ella, ni impide pasar a administrador a quien no tiene una si la edición no menciona la tienda.
