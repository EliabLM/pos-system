# Las organizaciones se crean de una en una

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #357, #405 y #411; escrita aquí en la limpieza de comentarios (#428, spec #424).
> **Aplica a:** `packages/core/src/adapters/prisma/organizations.ts`, `business-config.ts`, `packages/core/src/domain/nit.ts` e `initial-catalog.ts`.

Crear un negocio comprueba que el NIT esté libre, y un trigger de la base deriva del nombre un `slug` único mirando los que ya existen. Las dos cosas fallan si otra creación inserta a la vez, así que cada una espera su turno en un bloqueo (`pg_advisory_xact_lock`) común a todas.

## Los tiempos

Cada creación que espera ocupa una conexión del pool, que es el de todos los negocios. Por eso la espera es corta y el resultado es un 503 que se puede reintentar:

- 5 segundos para el turno (`lock_timeout`), que después vuelve a su valor normal: el límite es del turno, no de las escrituras que siguen;
- 5 segundos para conseguir conexión (`maxWait`). Va por debajo de los 10 que espera el pool por defecto, para que un pool lleno sea siempre el error `P2028`, que es el que se traduce a 503;
- 20 segundos para la transacción, que hace unas 50 inserciones y puede esperar a otra creación.

## Consecuencias

- Todo va en una transacción: la organización, la membresía, el vendedor propio, el giro y los catálogos. Si algo falla no queda nada.
- Usa `systemDb`: la organización todavía no existe y el NIT es único entre todas. El id de la persona sale de `requireOnboardingUser()`, nunca del cliente.
- Aunque haya turno, el índice único del NIT es la última defensa, y su error se traduce a conflicto. Hoy ninguna otra operación escribe el NIT de un negocio; el turno no protegería de una que se agregue.
- **El NIT tiene una sola forma:** sin puntos ni espacios y con guion antes del dígito de verificación, si lo trae. `normalizeNit` la aplica en el formulario, la web y la API, y la migración `20261206010000_nit_unico_por_negocio` la aplicó a las filas viejas. Si cambia la regla, dos escrituras del mismo NIT dejarían de chocar. No tiene dependencias porque el formulario la importa.
- **El giro se elige al crear el negocio y no cambia.** Su clave (`business_type`) no se crea ni se edita desde la configuración. Sin giro, los catálogos son los de una zapatería.
- Los medios de pago iniciales no incluyen Crédito, porque la venta lo rechaza (#325).
