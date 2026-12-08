# Actualización de dependencias

- **Objetivo:** decir cuándo y cómo se suben las dependencias.
- **Fecha:** 2026-12-07 (#214).
- **Estado:** vigente.

## Cuándo

Dependabot ya no abre PR de versiones (decisión de Eliab): no hay
`.github/dependabot.yml`. El CTO analiza las dependencias **al cerrar cada spec
grande**. Solo se suben las importantes y las que tengan un problema de seguridad;
cada subida va en un issue y un PR normales.

Las alertas de seguridad de Dependabot son un ajuste del repositorio (Settings),
lo gestiona Eliab, y avisan sin abrir PR de versión. El análisis no depende de que
estén activas: también corre `pnpm audit`.

## Cómo

Hay un solo lockfile (#240), así que se revisa una vez, desde la raíz:

```bash
pnpm outdated -r
pnpm audit
```

Los `overrides` van en el `package.json` raíz: en un miembro, pnpm los ignora.

Además, revisar las acciones de `.github/workflows/`. Van fijadas por SHA con la
versión en un comentario (`@<sha> # vX.Y.Z`): al subir una se cambian los dos.

## Reglas al subir

| Paquete | Regla |
|---------|-------|
| `prisma`, `@prisma/*` | Se suben a la vez en client y server, con la misma versión (guarda en `scripts/ci/toolchain-config.test.mjs`). Versión exacta (hoy 7.10.1): `latest` de `prisma` en npm es la 8 RC. La 8 exige migrar código. |
| `typescript` | La 7 espera a que Next y typescript-eslint la soporten (typescript-eslint 8.74 llega hasta `<6.1`). |
| `next`, `eslint-config-next` | Una versión mayor es una tarea propia, no una subida de rutina. |
| `@types/node` | Su versión mayor sigue a `.nvmrc`. |
| `@types/react` | La raíz declara la misma versión que la web (guarda en `toolchain-config.test.mjs`): varias librerías importan sus tipos sin declararlos y, sin esto, toman la de la app y la web no compila (#240). |
| `expo*`, `@expo/*`, `eslint-config-expo`, `react`, `react-dom`, `react-native*` en `pos-system-app` | Las fija el SDK de Expo: se suben con `expo install`. |

## Avisos que se dejan

### `glob` 7 vía `exceljs` (moderado, #225)

[GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) pide
`glob` 14.0.6 o posterior. No se fuerza con un override: `rimraf` 2 (bajo
`unzipper`) llama a `glob(...)` como función y esa forma ya no existe en la 14.
La exportación a Excel del navegador no ejecuta `glob`. Se revisa cuando
`exceljs` publique una versión que lo suba.

### Override `exceljs>uuid` (#225)

Fija `uuid` en la serie 11, la última con CommonJS, que es lo que usa `exceljs`.
Se quita cuando `exceljs` pida por sí mismo una versión sin avisos. El navegador
carga el paquete ya compilado de `exceljs` (`dist/exceljs.min.js`), que trae su
propia copia de `uuid`: el override solo cambia lo instalado en Node.
