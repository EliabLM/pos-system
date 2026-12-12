# La configuración del repo y lo que vigilan sus guardas

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Escrita en la limpieza de comentarios (#436, spec #424).
> **Aplica a:** `scripts/ci/`, `pos-system-client/next.config.ts` y `pos-system-client/eslint.config.mjs`.

Varias líneas de configuración parecen sobrar y sostienen algo que solo se nota en producción o en el CI. Las pruebas de `scripts/ci/` las vigilan. Corren con `node --test` en el primer paso del CI, antes de instalar, así que no pueden usar dependencias.

## Lo que vigilan

- **Prisma va en versión exacta** y **no hay actualizaciones automáticas de versión** ([dependencias.md](../maintenance/dependencias.md)).
- **Un solo lockfile** para todo el monorepo (#240) y los `overrides` en la raíz: pnpm no lee los de un paquete.
- **La raíz fija los `@types/react` de la web:** varias librerías los importan sin declararlos y, con la versión de la app, la web no compila.
- **Las imágenes de la API se instalan con `--no-optional`:** si no, pnpm trae los peers opcionales de otros paquetes (Next, React Native) y `node_modules` pasa de unos 100 MB a 1,3 GB.
- **El despliegue:** el CI publica las imágenes arm64 en GHCR, desplegar es manual y en el repo no hay secretos ni restos de Vercel o Supabase ([estrategia-despliegue.md](../deployment/estrategia-despliegue.md)).
- **Las imágenes arm64 se construyen en runners arm64,** como producción: con QEMU la construcción ya se rompió.
- **El CI compara `schema.prisma` con las migraciones,** porque un desajuste ya llegó a `main` (#168, #171).
- **El CI corre el typecheck, el lint y las pruebas de la app:** compilar el APK no detecta un error de tipos ni una sesión rota (#247, #248).
- **La app declara la versión de React en ESLint:** al detectarla sola, `eslint-plugin-react` se cae con ESLint 10.
- **El único check obligatorio depende de todos los demás trabajos:** uno que no esté en sus `needs` no impediría fusionar.
- **El APK se compila solo si cambia algo de la app** (#290). Un filtro de rutas no basta con un solo lockfile: subir una dependencia de la web la recompilaría, así que `app-apk-changes.mjs` sigue las dependencias de la app dentro del lockfile. Corre antes de `pnpm install`, así que tampoco usa dependencias.

## En la web

- **`next.config.ts`** genera un servidor autónomo para la imagen y traza desde la raíz del monorepo ([docker-produccion.md](../deployment/docker-produccion.md)). `exceljs` va en `serverExternalPackages` para que Node lo cargue sin empaquetar ([dependencias.md](../maintenance/dependencias.md)).
- **`eslint.config.mjs`** resuelve los plugins desde `eslint-config-next`, que es quien los declara. Si no, salen del hoist oculto de pnpm, compartido por todo el workspace, donde puede ganar la versión de otro proyecto.
