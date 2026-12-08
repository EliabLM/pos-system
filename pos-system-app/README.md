# pos-system-app

App móvil de POS Ágil: Expo SDK 58 con expo-router. Hoy tiene tres cosas: iniciar sesión
con la cuenta de la web, ver quién eres (`GET /api/v1/me`) y cerrar sesión.

## Comandos

Desde la raíz del repo, `pnpm install` instala todo (Node 24, ver `.nvmrc`) y
`pnpm -r --filter './packages/*' build` compila los paquetes que la app importa
(`@pos/api-client` y `@pos/dto-types`). Desde esta carpeta:

```bash
pnpm typecheck   # tsc --noEmit (corre en la CI)
pnpm lint        # expo lint (corre en la CI)
pnpm test        # vitest: la lógica de la sesión (corre en la CI)
pnpm start       # Metro para el development build ya instalado
```

La app es solo para Android e iOS: en el navegador no puede iniciar sesión (la API no abre
CORS y `expo-secure-store` no existe allí).

## API

`EXPO_PUBLIC_API_URL` es el origen de la API, sin `/api/v1`; sin definirla se usa
`https://api.posagil.com`. Para otra, copia `.env.example` a `.env.local` y reinicia Metro
con `pnpm start --clear`. Con una API local, el celular necesita la IP del computador (no
`localhost`) y esa misma URL como `BETTER_AUTH_URL` de la API.

## Sesión

- `@better-auth/expo` guarda la cookie de la API (`pos-api.session_token`) en
  `expo-secure-store` (Keychain en iOS, Keystore en Android).
- `src/features/session/session.ts` es lo único que entra, sale y pregunta quién está dentro.
  Un 401 de cualquier llamada hecha con su cliente borra la sesión y vuelve al inicio.
- Antes de pedir `/me` llama a `/api/auth/get-session`: así el celular recibe el nuevo
  vencimiento (7 días desde el último uso).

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
