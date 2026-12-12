# Un campo de dinero borrado pasa NaN al formulario, no `undefined`

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #263; escrita aquí en la limpieza de comentarios (#431, spec #424).
> **Aplica a:** costo y precio de venta en `pos-system-client/src/app/dashboard/products/features/new-product.tsx`.

Al quedar vacío, `NumericFormat` entrega `floatValue` sin valor. Si eso llega a `react-hook-form` como `undefined`, el formulario vuelve a poner el valor inicial: al editar un producto reaparece el precio guardado y lo que se teclea después se mezcla con él.

Por eso el campo pasa `values.floatValue ?? NaN`. `yup` rechaza `NaN` como valor no válido y `moneyInputValue` lo muestra como campo vacío.
