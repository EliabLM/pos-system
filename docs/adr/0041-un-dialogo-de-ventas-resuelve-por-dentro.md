# Los diálogos de ventas confirman y muestran el error por dentro

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en la web de ventas y abonos; escrita aquí en la limpieza de comentarios (#431, spec #424).
> **Aplica a:** `sale-payments-section.tsx`, `sale-payment-form-dialog.tsx`, `action-component.tsx` y `cancel-sale-prompt.ts` en `pos-system-client/src/app/dashboard/sales/features/`.

- **Eliminar un abono se confirma en su propia fila.** El detalle de la venta es un diálogo modal, y una SweetAlert abierta encima no se puede pulsar.
- **La anulación desde el menú de la venta no deja escapar el error de `preConfirm`** (`runCancelSalePreConfirm`): muestra el mensaje del servidor dentro de la SweetAlert y devuelve `false`. Si la promesa se rechazara, el diálogo se quedaría cargando. Las de activar y desactivar clientes, proveedores y usuarios hacen lo mismo con `confirmWrite` (`pos-system-client/src/lib/confirm-write.ts`).
- **El formulario de un abono se monta cada vez que se abre.** Así arranca con los datos del abono que se corrige o, si es nuevo, con el saldo como monto, y no con lo que quedó de la vez anterior.
