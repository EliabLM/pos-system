# pos-system-app

App móvil de POS Ágil: Expo SDK 58 con expo-router. Hoy es la plantilla de Expo, sin
funciones de negocio.

## Comandos

Desde la raíz del repo, `pnpm install` instala todo (Node 24, ver `.nvmrc`). Desde esta
carpeta:

```bash
pnpm typecheck   # tsc --noEmit (corre en la CI)
pnpm lint        # expo lint (corre en la CI)
pnpm start       # Metro para el development build ya instalado
pnpm web         # la app en el navegador
```

## Development build

La app usa `expo-dev-client`, no Expo Go. El binario se compila **en tu computador**, no en
el VPS ni en la CI.

Android (necesita Android Studio con su SDK y JDK, y un emulador o un celular con
depuración USB):

```bash
pnpm android     # expo run:android: genera android/, compila, instala y abre la app
```

iOS (solo en un Mac con Xcode):

```bash
pnpm ios         # expo run:ios
```

Las carpetas `android/` e `ios/` se generan y no se versionan. Después de la primera
compilación basta `pnpm start`; hay que volver a compilar al cambiar dependencias nativas o
`app.json`.

El identificador de la app en las dos plataformas es `com.posagil.app`.
