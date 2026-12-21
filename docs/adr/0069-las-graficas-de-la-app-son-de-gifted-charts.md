# Las gráficas de la app salen de react-native-gifted-charts

> **Fecha:** 2026-12-20 · **Estado:** Aceptada (#629, spec #622).
> **Aplica a:** `pos-system-app/src/ui/charts/`.

El Inicio y los reportes de la app (#632 a #635) necesitan gráficas de barras y de líneas. La app usa `react-native-gifted-charts`, que dibuja con `react-native-svg` (módulo nativo del SDK de Expo, instalado con `npx expo install`) y pide `expo-linear-gradient` para sus degradados.

Las pantallas no importan la librería: usan `LineChart` y `BarChart` de `src/ui/charts/`, que reciben puntos `{ label, value }` o, para comparar varias series con su leyenda, `labels` y `series` (#632); las pérdidas se dibujan bajo el eje. Dicen cada punto en su etiqueta de accesibilidad y ponen los ejes en pesos cortos. Cambiar de librería toca solo esa carpeta.

## Opciones consideradas

- **`victory-native`:** descartada. Pide `react-native-skia`, un motor de dibujo completo que hace más pesado el APK, para dos tipos de gráfica.
- **Dibujar las gráficas a mano sobre `react-native-svg`:** descartada. Ejes, escalas y áreas son código propio que mantener en cada reporte.

## Consecuencias

- El APK de la app hay que reconstruirlo: son dos módulos nativos nuevos.
- La librería deja temporizadores sin cancelar: una prueba que dibuja una gráfica fuera de una pantalla espera al final (`test/settle-charts.ts`).
