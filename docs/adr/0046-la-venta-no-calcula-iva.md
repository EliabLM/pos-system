# La venta no calcula IVA

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#432, spec #424).
> **Aplica a:** `pos-system-client/src/components/quick-sale-dialog.tsx` y los totales de `packages/core/src/adapters/prisma/sales.ts`.

El total de una venta es la suma de sus líneas. No hay tasa de IVA configurada ni columna que lo guarde. La venta rápida muestra una fila «IVA (0%)» con el impuesto fijo en cero, porque así lo pedía su especificación.

## Consecuencias

- Cobrar IVA no es cambiar ese cero: hace falta decidir las tasas, guardar el impuesto en la venta y contarlo en los reportes.
