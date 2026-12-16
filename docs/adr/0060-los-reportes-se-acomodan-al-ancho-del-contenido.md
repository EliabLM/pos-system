# Los reportes se acomodan al ancho que les deja el menú lateral

> **Fecha:** 2026-12-13 · **Estado:** Aceptada e implementada (#541, #548, #564).
> **Aplica a:** `pos-system-client/src/app/dashboard/reports/`.

En la tableta y en el portátil pequeño el menú lateral se lleva 288 px, así que el ancho de la ventana no dice cuánto mide un reporte: a 768 px le quedan unos 470.

- **Las columnas se deciden por el ancho del contenido**, no de la ventana. El contenedor de `reports/layout.tsx` es `@container` y las rejillas usan `@xl`, `@3xl` o `@min-[…]`, nunca `md:` o `lg:`. El contenedor además deja de crecer con lo que lleva dentro: una tabla ancha se desplaza en su caja y no ensancha la página.
- **Los umbrales salen de una cifra de miles de millones en `text-3xl`**, que pide una tarjeta de unos 232 px: dos columnas desde `36rem`, tres desde `50rem` y cuatro desde `60rem`. Cuatro columnas caben ya a 1280 px de ventana.
- **Las barras con nombres van acostadas a cualquier ancho** (`components/name-axis.tsx`, #548). El nombre se escribe completo junto a su barra, en varias líneas, y el gráfico crece una fila por nombre. Con los nombres en diagonal bajo cada barra, o acortados en los datos, un nombre largo no se lee.
- **Un nombre que no cabe en su fila reserva `1em` a la derecha para los puntos suspensivos** (#558). Chromium alinea la línea a la derecha antes de añadirle el `…`, que sin ese espacio queda fuera del recorte. Solo lo lleva la etiqueta recortada: un nombre que cabe no se mueve. `scrollWidth` suma ese espacio al desborde, así que la prueba compara lo pintado con y sin recorte.
- **El globo de un gráfico con nombres se acomoda dentro del gráfico, no del área de las barras** (`NameTooltip`, #564). Recharts lo encierra en el área de las barras, y cuando esa área es más angosta que el globo (240 px) lo ancla a su borde izquierdo y lo deja salir por la derecha. En ese caso se pega al borde derecho del gráfico y tapa parte de los nombres del eje.
- **Una tarjeta, fila o leyenda con un nombre se deja encoger** (`min-w-0` en la rejilla y corte de palabra): un nombre sin espacios ensanchaba la página.

`e2e/reports-wide-p0.spec.ts` recorre los reportes a 768 y 1024 px. Un reporte nuevo se añade a su lista, y un gráfico nuevo con nombres, a la de `e2e/report-chart-names-p0.spec.ts`.
