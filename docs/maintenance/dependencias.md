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

El repositorio tiene dos lockfiles, así que se revisan los dos:

```bash
# desde la raíz: server, app y packages
pnpm outdated -r
pnpm audit

# desde pos-system-client/
pnpm outdated
pnpm audit
```

Además, revisar las acciones de `.github/workflows/`. Van fijadas por SHA con la
versión en un comentario (`@<sha> # vX.Y.Z`): al subir una se cambian los dos.

## Reglas al subir

| Paquete | Regla |
|---------|-------|
| `prisma`, `@prisma/*` | Se suben a la vez en client y server, con la misma versión (guarda en `scripts/ci/toolchain-config.test.mjs`). La 7 y posteriores exigen migrar código; la deuda está en #139. |
| `typescript` | La 7 espera a que Next y typescript-eslint la soporten (typescript-eslint 8.74 llega hasta `<6.1`). |
| `next`, `eslint-config-next` | Una versión mayor es una tarea propia, no una subida de rutina. |
| `@types/node` | Su versión mayor sigue a `.nvmrc`. |
| `expo*`, `@expo/*`, `eslint-config-expo`, `react`, `react-dom`, `react-native*` en `pos-system-app` | Las fija el SDK de Expo: se suben con `expo install`. |
