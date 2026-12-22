# Verificar la app del worktree

Un solo comando levanta la web y la API del worktree donde lo corres, contra una base de datos de prueba y con el negocio de la semilla, para ver un cambio funcionando antes de abrir el PR (spec #583, #584).

## Uso

```bash
pnpm verificar                  # desde cualquier carpeta del worktree
pnpm verificar apagar <PID>     # apaga esa verificación y todos sus hijos
```

Al terminar de preparar, imprime la dirección y el PID:

```
App de POS lista
  Web:    http://127.0.0.1:3101
  API:    http://127.0.0.1:3102/api/v1
  PID:    12345
  Apagar: pnpm verificar apagar 12345
```

- Puertos: la web en **3101** y la API en **3102**. Se pueden cambiar con `POS_VERIFICAR_PUERTO` (y `POS_VERIFICAR_PUERTO_API`, por defecto el de la web más uno), por ejemplo en las pruebas.
- Sin nada que preparar a mano: si el worktree no tiene `node_modules`, el comando corre `pnpm install --frozen-lockfile`. Necesita el Node de `.nvmrc` (lo busca en el que lo corre, en `POS_VERIFICAR_NODE` y en `~/node24/node/bin/node`) y PostgreSQL 15 o más (`/usr/lib/postgresql/*/bin`, o `POS_VERIFICAR_PG_BIN`).
- Tarda de 30 s a unos minutos según el estado de `node_modules`. La web corre con `next dev`: la primera visita a cada pantalla compila, y las capturas muestran el indicador de Next abajo a la izquierda.
- El registro de lo que pasa queda en `~/.local/state/pos-verificar/<puerto>.log` (`POS_VERIFICAR_ESTADO` cambia la carpeta).
- Dos verificaciones a la vez no caben: el puerto es uno. Para sacar el «antes» de un commit base, apaga la primera, cambia de commit y vuelve a correr el comando.
- Para sacar las capturas y consultar la base: [EVIDENCIA.md](./EVIDENCIA.md).

## Qué levanta

1. Un PostgreSQL propio y desechable en un puerto libre de `127.0.0.1`, con una clave aleatoria por corrida. Es la base `pos_test` que usan también las pruebas de integración y el CI; nada se conecta a las bases de producción ni se leen sus credenciales.
2. Los roles `pos_app` y `pos_migrator` (`rls-roles.sql`), las migraciones y la semilla de `pos-system-client/prisma/seed.ts`.
3. La API (`tsx src/server.ts`), con el rol `pos_app`, es decir, con RLS como en producción, y la web (`next dev`), que desde #680 arranca sin variables de la base ni del almacenamiento: solo `API_INTERNAL_URL`.

Todo cuelga de un proceso (el PID impreso). `apagar` le manda SIGTERM, espera a que cierre la base y los servidores, y a lo que quede vivo de ese árbol lo mata. Al apagar se borra la base. Nunca usa `pkill -f` ni `killall`, y se niega a apagar un PID que no sea una verificación de este comando.

Si algún puerto ya está ocupado, el comando dice qué proceso lo tiene y de qué worktree es, y no lo toca. Si es una verificación, dice qué PID usar para apagarla.

## Usuarios de prueba

Son los de la semilla sintética (ver [RUNBOOK](./RUNBOOK.md)); sirven solo en la base desechable de la verificación. El comando no imprime contraseñas.

| Correo | Contraseña | Rol |
|--------|------------|-----|
| `propietario@pos.test` | `Propietario123!` | Propietario de `Pos Demo Org` |
| `administrador@pos.test` | `Administrador123!` | Administrador de la Tienda Central |
| `turno@pos.test` | `Turno123!` | Administrador para probar turnos |
| `propietario.isolation@pos.test`, `administrador.isolation@pos.test` | las de la semilla | Segundo negocio, para aislamiento |

La web los acepta en `/auth/login` y la API en `POST /api/auth/sign-in/email`.

## Prueba

```bash
pnpm test:verificar
```

Arranca la app en puertos libres, espera a que la web y la API respondan, comprueba que un segundo arranque no apaga el primero, la apaga por PID y comprueba que no queda ningún proceso, que el puerto se libera y que la base se borra. Las otras pruebas cubren el puerto ocupado y el rechazo de un PID ajeno. No corre en el CI: levanta el stack completo.
