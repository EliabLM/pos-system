# @pos/core

Núcleo compartido por las entradas de POS Ágil (ADR 0002): las server actions de
la web y, desde #242, la API de Express. No depende de Next ni de Express.

## Capas (`src/`)

| Carpeta | Qué hay |
|---------|---------|
| `domain/` | Actor y `ActorError`, reglas de correo y contraseña, mensajes de autenticación. |
| `application/` | Resolución del actor (sobre puertos) y la organización de la petición (`tenant-context`). |
| `adapters/prisma/` | `createPrismaClient()`, `prisma` y `systemDb` con aislamiento por organización (#26). |
| `adapters/auth/` | Configuración de Better Auth (`createAuth()`) y el actor sobre Better Auth y la base. |
| `generated/prisma/` | Cliente generado desde `pos-system-server/prisma/schema.prisma`. Va en git. |

Lo público es lo que declara `exports` en `package.json`.

## Cómo lo usa una entrada

```ts
const auth = createAuth(rules, plugins);      // @pos/core/auth
const actors = createActorResolver(auth);     // @pos/core/actor
const actor = await actors.requireActor(headers, { roles: ['OWNER'] });
```

- `headers` son las de la petición. Pásalas **sin un `await` antes** (acepta una
  promesa): la organización solo llega a las consultas del llamador si el núcleo
  la abre antes del primer `await`.
- `rules` son el vendedor propio y la auditoría que disparan el login y las
  invitaciones. Aún no están en el núcleo (#241 no movió reglas de negocio).
- `plugins` son los propios de la entrada (la web: `nextCookies`).

## Comandos

```bash
pnpm --filter @pos/core db:generate   # cliente de Prisma
pnpm --filter @pos/core build         # tsc → dist/ (lo que importan las entradas)
pnpm --filter @pos/core lint
```

`pnpm install` ya genera y compila. Después de editar el núcleo hay que
compilarlo: las entradas importan `dist/`. Sus pruebas son las de las entradas
(`pos-system-client`).
