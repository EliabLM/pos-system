# El vendedor propio se repara al iniciar sesión

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #75 y #87; escrita aquí en la limpieza de comentarios (#427, spec #424).
> **Aplica a:** `own-seller.ts` en `packages/core/src/adapters/prisma/` y el inicio de sesión en `packages/core/src/adapters/auth/auth.ts`.

Todo propietario y administrador tiene su vendedor propio (glosario, Vendedor), que se crea con la membresía. Al aceptar una invitación eso no puede ir en una sola transacción: Better Auth crea la membresía y nuestro código corre después. Si falla, queda una persona activa sin vendedor, y la venta rápida y el asistente no tienen a quién atribuir sus ventas.

Por eso `ensureOwnSellers` corre en cada inicio de sesión y crea los que falten. Es idempotente: los que ya existen, también los dados de baja, se quedan como están.

## Consecuencias

- Parece trabajo repetido en el inicio de sesión, pero quitarlo deja sin arreglo a esas personas.
- El nombre del vendedor propio sigue al de la persona (`syncOwnSellerName`). El de un vendedor borrado no se toca, porque es histórico.
