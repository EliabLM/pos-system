# Los reportes se acomodan al ancho que les deja el menú lateral

> **Fecha:** 2026-12-13 · **Estado:** Aceptada e implementada (#541).
> **Aplica a:** `pos-system-client/src/app/dashboard/reports/` y `hooks/use-beside-sidebar.ts`.

En la tableta y en el portátil pequeño el menú lateral se lleva 288 px, así que el ancho de la ventana no dice cuánto mide un reporte: a 768 px le quedan unos 470.

- **Las columnas se deciden por el ancho del contenido**, no de la ventana. El contenedor de `reports/layout.tsx` es `@container` y las rejillas usan `@xl`, `@3xl` o `@min-[…]`, nunca `md:` o `lg:`. El contenedor además deja de crecer con lo que lleva dentro: una tabla ancha se desplaza en su caja y no ensancha la página.
- **Los umbrales salen de una cifra de miles de millones en `text-3xl`**, que pide una tarjeta de unos 232 px: dos columnas desde `36rem`, tres desde `50rem` y cuatro desde `60rem`. Cuatro columnas caben ya a 1280 px de ventana.
- **Entre 768 y 1279 px las barras con nombres van acostadas** (`useBesideSidebar`). Con los nombres en diagonal bajo cada barra, un nombre largo se corta. En el teléfono y desde 1280 px siguen verticales.

`e2e/reports-wide-p0.spec.ts` recorre los reportes a 768 y 1024 px. Un reporte nuevo se añade a su lista.
