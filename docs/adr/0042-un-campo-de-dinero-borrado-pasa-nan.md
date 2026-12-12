# Un campo de dinero borrado pasa NaN al formulario, no `undefined`

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #263; escrita aquí en la limpieza de comentarios (#431, spec #424).
> **Aplica a:** `pos-system-client/src/lib/money-input.ts`, los campos de dinero de la web y el costo y precio de venta en `new-product.tsx`.

Al quedar vacío, `NumericFormat` entrega `floatValue` sin valor. Si eso llega a `react-hook-form` como `undefined`, el formulario vuelve a poner el valor inicial: al editar un producto reaparece el precio guardado y lo que se teclea después se mezcla con él.

Por eso el campo pasa `values.floatValue ?? NaN`. `yup` rechaza `NaN` como valor no válido y `moneyInputValue` lo muestra como campo vacío.

## Todo campo de dinero

Ampliado en la limpieza de comentarios (#434, spec #424).

- Los campos editables de dinero son `<NumericFormat {...moneyInputProps}>`: el punto escrito es de miles, nunca decimal, así que «25.000» no se lee como 25. En el teléfono abre el teclado con coma decimal.
- El `value` pasa por `moneyInputValue` cuando el estado no puede guardar «vacío» (un número, o un formulario que restaura su valor inicial). Sin eso, borrar el campo trae de vuelta una cifra con el cursor delante y «25.000» se guarda como 250.000 (#263). El cero se muestra vacío y un «0» escrito se queda en pantalla.
- `test/money-input-guard.test.mjs` falla si un campo se salta cualquiera de las dos cosas, salvo las excepciones que lista.

