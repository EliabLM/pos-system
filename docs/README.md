# Documentación del Sistema POS

> **¿Primera sesión? Empezá por [`STATUS.md`](./STATUS.md)** — estado actual del proyecto y próximo paso.

## Estructura

```
docs/
├── STATUS.md        # Estado actual y próximo paso — leer primero, actualizar siempre
├── adr/             # Decisiones de arquitectura
├── planning/        # Análisis y planes de alto nivel
├── features/        # Una carpeta por feature (specs y planes de implementación)
├── auth/            # Autenticación y autorización
├── deployment/      # Deploy, SSL, infraestructura y fixes de producción
├── maintenance/     # Guías operativas recurrentes
└── agents/          # Configuración de las skills de ingeniería para agentes
```

## Índice

### Planificación

| Documento | Descripción |
|-----------|-------------|
| [migracion-3-proyectos.md](./planning/migracion-3-proyectos.md) | Plan de migración a 3 proyectos y a una API: ajustes del 8-dic-2026, orden de los 7 specs y recetas |
| [separacion-api.md](./planning/separacion-api.md) | Propuesta de abrir la API desde el client (#29). Rechazada el 8-dic-2026 ([ADR 0002](./adr/0002-nucleo-unico-con-dos-entradas.md)) |
| [ANALISIS_FEATURES_Y_OPORTUNIDADES.md](./planning/ANALISIS_FEATURES_Y_OPORTUNIDADES.md) | Comparativa con POS del mercado; 47 oportunidades identificadas |

### Decisiones de arquitectura (ADR)

| Documento | Descripción |
|-----------|-------------|
| [Índice por zona](./adr/README.md) | Qué decisiones aplican a cada parte del código. Se lee antes de cambiarla (#426) |

### Features

| Documento | Descripción | Estado |
|-----------|-------------|--------|
| [features/offline-mode/](./features/offline-mode/PLAN_IMPLEMENTACION_OFFLINE_MODE.md) | Plan en 5 fases para capacidad offline (PWA) | 📋 Pendiente — prioridad alta |
| [features/purchase/](./features/purchase/PLAN_MODULO_COMPRAS.md) | Plan del módulo de compras | 📋 Pendiente |
| [features/asistente/conecta-claude.md](./features/asistente/conecta-claude.md) | Guía para el comerciante: conectar Claude a POS Ágil, permisos Consultar y Operar, ejemplos y cómo desconectarlo. La autorización y las herramientas del MCP están en `/api/v1/docs` y en el [README del server](../pos-system-server/README.md#asistente-por-mcp-332) | ✅ Escrita (#337) — pendiente de revisión |
| [features/auditoria/README.md](./features/auditoria/README.md) | Bitácora (antes Auditoría): qué se registra, cómo se escribe, la pantalla y cómo se consulta | ✅ Implementado (#27) |
| [features/cuentas-por-pagar/README.md](./features/cuentas-por-pagar/README.md) | Cuentas por pagar a proveedores: pagos de una compra, anticipos y su saldo por pagar, solo el propietario, sin caja ni turno; reglas, API y la web | 🚧 Pagos, plan, saldos iniciales, pantalla de Cuentas por pagar y asistente (#763 a #768, #774) |
| [features/cuentas-por-cobrar/README.md](./features/cuentas-por-cobrar/README.md) | Cuentas por cobrar a clientes: el total, lo vencido, lo de los próximos 7 días y quién debe, en el núcleo, la API y la web | 🚧 Ver quién debe (#897); la cuenta del cliente, el abono repartido, los saldos iniciales y la app en los demás tickets del spec #893 |
| [features/aviso-de-vencimientos/README.md](./features/aviso-de-vencimientos/README.md) | Aviso de vencimientos por correo al propietario a las 7:00 a. m.: cuándo sale, qué trae, registro de envíos y la tarea de la API | 🚧 Envío diario (#810); confirmar el correo, interruptor y recordatorio en web y app (#812, #814, #815), baja desde el correo y tope; los rebotes (#816) en otro ticket del spec #808 |
| [features/prestamos/README.md](./features/prestamos/README.md) | Préstamos del negocio: registrar con o sin entrada de dinero, lista con el capital que se debe, detalle, editar y borrar, pagos con capital e intereses y Pagar todo; solo el propietario, sin caja ni turno; reglas, API y la web | 🚧 Base, pagos y vencido en la API y la web (#828, #829, #835); plan, reportes, avisos y app en los demás tickets del spec #820 |
| [features/gastos/README.md](./features/gastos/README.md) | Gastos del negocio: registrar y ver los de hoy, solo el propietario, sin caja ni turno; categorías de gasto; reglas, API y la app | ✅ Registrar, editar, filtrar, categorías y los reportes Pérdidas y ganancias y Entradas y salidas de dinero (#574 a #579) |
| [features/reportes/README.md](./features/reportes/README.md) | Reportes y dashboard: las consultas compartidas en el núcleo, los reportes de ventas, financieros, de inventario y de clientes en la API (solo propietario, COP, días de Colombia), el dashboard (cualquier miembro) y cómo añadir un reporte | ✅ Ventas (#359), financieros e inventario (#360), clientes (#361) y dashboard (#362) en la API |
| [features/ventas/README.md](./features/ventas/README.md) | Ventas: crear venta, lista, detalle, anulación, abonos y saldo por cobrar del cliente en el núcleo, la web, la API y la app, con las reglas del spec 4 (pagos que suman el total, venta a crédito con vencimiento, sin medio «Crédito») | ✅ Implementado (#325, #322, #323, #324); venta pendiente de aprobación (#326, #327, #328, #329) |
| [features/turnos/README.md](./features/turnos/README.md) | Turnos de caja: apertura, venta con turno, cierre ciego con arqueo, historial y reporte de cierre, y las reglas del spec 3 | ✅ Implementado (#77, #309) |
| [features/purchase/CONSECUTIVO_COMPRAS.md](./features/purchase/CONSECUTIVO_COMPRAS.md) | Especificación del consecutivo diario UTC por organización y límites de concurrencia | POS-02a en revisión |
| [features/testing/playwright-test-plan.md](./features/testing/playwright-test-plan.md) | Plan de pruebas E2E (Playwright): matriz de 180 escenarios, suites, seed idempotente, RBAC dual-layer (middleware + server actions) | ✅ Plan cerrado (suposiciones verificadas contra código) — faltan probar stack + specs P1/P2 |
| [features/testing/SEED-DESDE-CERO.md](./features/testing/SEED-DESDE-CERO.md) | Instalación limpia con migraciones, fixtures de dos tenants y verificación repetible | Implementado; validación descrita en STATUS |
| [features/testing/RUNBOOK.md](./features/testing/RUNBOOK.md) | Cómo correr la suite E2E: docker compose + seed + specs, credenciales sembradas, troubleshooting | ✅ Listo — pendiente primera corrida contra el stack |
| [features/testing/VERIFICAR.md](./features/testing/VERIFICAR.md) | Levantar la web y la API del worktree con una base de prueba y la semilla (`pnpm verificar`), puertos 3101 y 3102, apagarlas por PID y usuarios de prueba | ✅ Implementado (#584) |
| [features/testing/EVIDENCIA.md](./features/testing/EVIDENCIA.md) | Check de CI `evidencia-pr` (#586) y capturas de página completa en laptop y celular, antes y después de un commit base (`pnpm capturas`) y consulta de solo lectura a la base local (`pnpm consulta`) | ✅ Implementado (#585) |
| `features/loyalty-program/`, `features/discounts/`, `features/taxes/` | — | Sin documentación |

### Autenticación y autorización

| Documento | Descripción |
|-----------|-------------|
| [AUTH_TARGET_SCHEMA.md](./auth/AUTH_TARGET_SCHEMA.md) | **Postura de target de auth** — decisiones D3, schema Prisma target, JWT claims, refresh rotation, gaps a cerrar. Fuente de verdad para Fase 1/2. |
| [AUTH_DEVELOPER_GUIDE.md](./auth/AUTH_DEVELOPER_GUIDE.md) | Sistema de autenticación JWT para desarrolladores (legacy — se reescribe en Fase 2) |
| [AUTHORIZATION_GUIDE.md](./auth/AUTHORIZATION_GUIDE.md) | Autorización y RBAC (histórico: roles Admin/Seller, hoy propietario/administrador) |
| [MIDDLEWARE_AUTH.md](./auth/MIDDLEWARE_AUTH.md) | Middleware de autenticación Next.js |
| [LOGOUT_STATE_CLEANUP.md](./auth/LOGOUT_STATE_CLEANUP.md) | Limpieza de estado al cerrar sesión |

### Deployment y producción

| Documento | Descripción |
|-----------|-------------|
| [estrategia-despliegue.md](./deployment/estrategia-despliegue.md) | Estrategia global: local (docker-compose) + producción (imágenes ARM64 en GHCR + Coolify + Postgres propio), publicación de la API, orden migrador → API → web, secretos y despliegue manual aprobado |
| [web-por-la-api.md](./deployment/web-por-la-api.md) | La web entra por la API (#669): reenvío de `/api/*`, una sola Better Auth, canal Web/App en la sesión, IP real, `API_INTERNAL_URL` y orden de despliegue (todos inician sesión una vez) |
| [auth-better-auth.md](./deployment/auth-better-auth.md) | Variables de Better Auth, cookie `Secure` e IP del cliente para el límite de intentos |
| [docker-local.md](./deployment/docker-local.md) | Levantar el stack completo local con `docker compose up` (solo local) |
| [docker-produccion.md](./deployment/docker-produccion.md) | Imágenes de producción (standalone, no root), health checks y servicio de migraciones |
| [aislamiento-bd.md](./deployment/aislamiento-bd.md) | Aislamiento por organización en PostgreSQL (roles, RLS, FK compuestas): estado en producción, cómo verificarlo y vuelta atrás |
| [imagenes-producto.md](./deployment/imagenes-producto.md) | Imágenes de producto en OCI Object Storage (#347): variables `S3_*`, orden de despliegue, script de copia del volumen, barrido de imágenes sin producto (#384) y qué pasa sin las variables |

### Mantenimiento

| Documento | Descripción |
|-----------|-------------|
| [commits.md](./maintenance/commits.md) | Formato de commits y título del PR, líneas de 72 caracteres, excepciones y cómo arreglar el check en rojo (#654) |
| [dependencias.md](./maintenance/dependencias.md) | Cuándo y cómo se suben las dependencias (sin Dependabot): análisis del CTO al cerrar cada spec grande |
| [comentarios.md](./maintenance/comentarios.md) | Regla de lint que prohíbe los comentarios, directivas permitidas y cómo se baja su base (#425) |
| [DEPENDENCIES_UPDATE.md](./maintenance/DEPENDENCIES_UPDATE.md) | Histórico: cambio de dependencias de Clerk a la autenticación propia |
| [rendimiento-listados-reportes.md](./maintenance/rendimiento-listados-reportes.md) | Reglas de paginación y agregación en BD, seed grande y medición de listados y reportes (#28) |

### Agentes

| Documento | Descripción |
|-----------|-------------|
| [issue-tracker.md](./agents/issue-tracker.md) | Cómo las skills de agentes usan GitHub Issues (`gh`) y las convenciones del equipo (etiquetas, títulos, ramas, PR) |
| [domain.md](./agents/domain.md) | Dónde leen las skills el contexto del dominio: `STATUS.md`, `GLOSSARY.md` y `docs/adr/` |

## Convenciones

1. **Doc nuevo** → carpeta de su categoría. **Feature nuevo** → `features/<nombre-del-feature>/`.
2. Todo doc empieza con: objetivo, fecha y estado (Pendiente / En progreso / Completado).
3. Al agregar un doc, **actualizar este índice** en el mismo commit.
4. Al completar trabajo que cambia el estado del proyecto, **actualizar `STATUS.md`** en el mismo commit.
5. Los docs se escriben en español; nombres de archivo descriptivos (no renombrar existentes sin actualizar referencias).
