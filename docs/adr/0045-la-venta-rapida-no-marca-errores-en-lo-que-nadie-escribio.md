# La venta rápida no marca como error lo que nadie escribió

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #254; escrita aquí en la limpieza de comentarios (#432, spec #424).
> **Aplica a:** `pos-system-client/src/components/quick-sale-dialog.tsx`.

El formulario valida al cambiar. Cuando es el propio diálogo el que lo vacía, no debe quedar en rojo:

- **Quitar el producto usa `form.reset`, no `setValue`.** Deja el botón de cobrar deshabilitado sin mostrar errores.
- **El campo del precio ignora las llamadas de `onValueChange` sin evento.** `NumericFormat` lo llama también cuando el formulario cambia el valor. Escribir y validar ahí marcaría el formulario recién vaciado.
