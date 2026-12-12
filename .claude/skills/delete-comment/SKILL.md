---
name: delete-comment
description: Limpia los comentarios de código de una carpeta (o de todo el repo) sin cambiar el código. Úsala para un ticket de limpieza de comentarios, para bajar `eslint-suppressions.json` o cuando el usuario escriba `/delete-comment [carpeta]`.
---

# /delete-comment

Argumento: una o más rutas; sin argumento, todo el repo. Cada comentario de la zona se **clasifica** antes de borrarse. Lo que vale se muda a un ADR o a un issue; el código compilado queda **idéntico**.

## 1. Inventario

```bash
node scripts/lint/comments.mjs inventory --summary [ruta...]   # cuántos por archivo y líneas que se irían
node scripts/lint/comments.mjs inventory [ruta...]             # cada comentario con su línea
```

Guarda el total: es el "antes" del PR. El inventario ya deja fuera el código generado y las directivas de herramientas.

Con más de unos 700 comentarios, parte la zona por carpetas y haz un PR por parte. Sin argumento, el resumen de todo el repo sirve para hacer ese reparto.

**Si el issue describe la zona sin rutas** ("ventas, abonos y turnos", "el resto del núcleo"), conviértela en una lista de archivos antes de clasificar:

1. Saca el resumen del paquete entero y marca los archivos cuyo nombre o exportaciones son de esa zona.
2. Suma los que solo usa esa zona (`grep` de sus importaciones) y las pruebas de todos.
3. Resta lo que nombran los otros tickets del spec y lo que ya tocan los PR abiertos (`gh pr diff <n> --name-only`). Un archivo que usan varias zonas va con el primer ticket que lo toca.
4. Compara el total con el que estima el issue. Si no se parecen, revisa el corte.

Guarda la lista y úsala como argumento en todos los pasos. Va en el PR, en "Decisiones tomadas", con lo que dejaste fuera y qué ticket lo recoge; si ninguno lo recoge, dilo.

## 2. Clasificar

Lee cada comentario **junto a su código** y ponle una categoría:

| Categoría | Qué es | Destino | Ejemplo real de este repo |
| --- | --- | --- | --- |
| **Tautology** | Se entiende leyendo el código o la prueba | Nada | `// CREATE` sobre `createBrandAction`; `/** The input parsed by its schema, or a 422… */` sobre `validate()` |
| **Stale** | Habla de algo que ya no es así | Nada | `/** No endpoint of /api/v1 takes input yet… */`, cuando ya hay decenas |
| **Excuse** | Justifica algo a medias | Issue | `// TODO - check subdomain availability`; `Fallback version using only preset buttons until calendar is installed` |
| **Decision Record** | Un porqué que no se deduce del código | ADR | `Idle connections can die… with no listener, Node exits the process`, sobre un `pool.on('error', () => undefined)` que parecía sobrar |

Casos dudosos:

- **La prueba del porqué:** imagina que alguien "simplifica" el código sin haber leído el comentario. Si rompería algo que ninguna prueba ni tipo delata, es Decision Record. Si no, Tautology. Si sigues dudando, Decision Record.
- **Stale se comprueba:** busca en el código lo que el comentario afirma antes de marcarlo.
- **Excuse o decisión:** si el equipo volvería a elegir lo mismo hoy, es decisión; si lo arreglaría con tiempo, es excusa. "Todavía", "por ahora", "until" y TODO apuntan a excusa.
- **TODO de algo ya hecho:** es Stale.
- **Número de issue:** juzga lo que dice el texto. La referencia sola es Tautology; ya está en git.
- **Mezclado:** reparte el contenido (la decisión al ADR, lo demás se borra) y cuéntalo una vez, en la primera que le toque de Decision Record, Excuse, Stale, Tautology.
- **Comentario que lee una herramienta** y el lint no deja pasar, como `/* @vite-ignore */`: borrarlo cambia su comportamiento. Trátalo como el paso 4, "No se puede borrar".

Terminas cuando la suma de las cuatro categorías es igual al total del inventario.

## 3. Mudar lo que vale

Esto va antes de borrar: después el texto ya no está a la vista.

**Decision Record → ADR.** Agrupa por decisión, no por comentario.

1. Busca si ya está escrita: el índice `docs/adr/README.md`, luego `grep` en `docs/adr/` y `GLOSSARY.md`. Si está completa, solo se borra; si le falta el porqué, amplía ese ADR.
2. Si no está, crea `docs/adr/NNNN-<tema>.md` con la forma de `0009-una-caida-de-la-base-no-tumba-la-api.md`: título que dice la decisión, fecha y estado, **Aplica a** con las rutas, el porqué y sus consecuencias. El número es el siguiente al mayor de `origin/main` y de los PR abiertos que agregan ADR (`gh pr list`, `gh pr diff <n> --name-only`).
3. **Contrasta cada afirmación, una por una.** El comentario pudo quedar viejo o contar solo una parte. No basta con la función que lo llevaba:
   - **El código:** el orden real de las comprobaciones, los bloqueos y las escrituras.
   - **Sus llamadores:** `grep` de la función en la web, la API, el asistente y los scripts. Busca también otro camino que haga lo mismo sin pasar por ella.
   - **La base:** los triggers, índices y `CHECK` de `pos-system-server/prisma/migrations/`. Lee qué aceptan, no solo que existen; vale la última migración que los toca.

   "Todo", "siempre", "nunca", "solo" y "ninguno" exigen buscar el caso contrario. Si aparece, nombra la excepción o acota la frase ("en la API", "desde Usuarios"). Un motivo se escribe solo si está en un comentario, un issue o un PR; si no, cuenta qué hace y calla el porqué.
4. Anótalo en `docs/adr/README.md`, en cada zona que toca.

**Excuse → issue.** Agrupa por causa.

1. Busca si ya existe, también cerrado: `gh issue list --state all --search "<palabras clave>"`. Si está abierto, úsalo. Si está cerrado y arreglado, el comentario era Stale.
2. Si no, créalo según "Convenciones del equipo" de `docs/agents/issue-tracker.md`, sin **Parent** (no es hijo del spec) y con esta primera línea en **What to build**: `Sale de la limpieza de comentarios (#424).` Di qué está a medias, dónde y qué cambia para el usuario.
3. Etiquetas: `backlog` y `prioridad:baja`. Si el usuario ya sufre el fallo, `prioridad:media` sin `backlog`.

Los ADR y los issues cuentan el problema con tus palabras: si el comentario traía una clave, un correo o un dato de una persona, ese dato se queda fuera.

Terminas cuando cada Decision Record tiene su ADR, cada afirmación de esos ADR está contrastada y cada Excuse tiene su número de issue.

## 4. Borrar

Borra los comentarios del inventario y nada más: el código, las directivas permitidas, el código generado, las migraciones y los archivos que no son TypeScript o JavaScript quedan como están. Si el comentario ocupaba sus propias líneas, se van completas; en JSX se van también las llaves de `{/* … */}`.

**No se puede borrar** cuando el lint o la comprobación fallan sin él (el único contenido de un `catch`, el que separa dos textos de JSX, el que lee una herramienta). Ese comentario se queda, sigue en la base y lleva un issue que lo resuelve.

Si al leer ves un fallo que ningún comentario menciona, déjalo en el PR, en "Hallazgos".

## 5. Comprobar

```bash
pnpm -r --filter './packages/*' build                     # en un worktree nuevo, el lint y el typecheck lo necesitan
pnpm lint:comments:prune                                  # baja las bases
node scripts/lint/comments.mjs inventory [ruta...]        # solo quedan los que no se pueden borrar
node scripts/lint/comments.mjs verify [ruta...]           # código idéntico frente a origin/main
pnpm lint:comments
```

`verify` compila cada archivo tocado sin comentarios, antes y después, y compara también los tipos y las directivas. Falla si el cambio toca otra cosa que código, Markdown o bases. Córrelo sin rutas: cubre el PR entero. Si dice que cambió el código, corrige el archivo hasta que pase.

Corre además el lint, el typecheck y las pruebas del paquete que tocaste.

## 6. PR

Commits separados: los ADR con su índice (`docs(adr)`) y el borrado con la base (`chore`). El cuerpo lleva este resumen, con las cifras de `inventory` y `verify`:

```markdown
| Categoría | Comentarios |
| --- | --- |
| Tautology | 11 |
| Stale | 1 |
| Excuse | 0 |
| Decision Record | 11 |
| **Total** | **23** |

- **Issues:** abiertos #… · ya existían #…
- **ADR:** creados … · ampliados … · ya lo cubrían …
- **Líneas borradas:** 35
- **Se quedan:** archivo y línea, por qué y su issue
- **Base:** 5.299 → 5.276
- **Comprobación:** la salida de `verify`
- **Hallazgos:** fallos vistos al leer, sin tocar
```

Antes de darlo por listo, trae `origin/main` con rebase y repite el paso 5. Si otro PR tomó tu número de ADR, renumera el tuyo y su línea del índice.
