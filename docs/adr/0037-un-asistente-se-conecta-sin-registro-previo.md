# Un asistente se conecta con OAuth y sin registro previo

> **Fecha:** 2026-12-12 · **Estado:** Aceptada. Implementada en #332, #334 y #336; escrita aquí en la limpieza de comentarios (#429, spec #424).
> **Aplica a:** `authorization.ts`, `pages.ts`, `pages-script.ts` y `mcp.ts` en `pos-system-server/src/assistant/`, y `assistant-connections.tsx` de la web.

La API es el servidor de autorización OAuth 2.1 de `/mcp`, con los plugins de Better Auth. Un asistente se identifica solo con la URL de su documento de metadatos (CIMD): nadie registra, edita ni lista clientes. Si se pudiera, cualquiera con una cuenta publicaría un cliente con el nombre de un asistente conocido que devuelve a la persona a su propio dominio.

Por eso `ASSISTANT_DISABLED_PATHS` cierra endpoints que los plugins montan solos. Incluye `/token`, del plugin `jwt`, que daría un JWT a cualquier sesión. Por lo mismo `jwt()` lleva `disableSettingJwtHeader`: sin esa opción, `/get-session` lo entrega en la cabecera `set-auth-jwt`. **Al actualizar Better Auth hay que revisar qué endpoints nuevos trae.** Entre ellos `/oauth2/delete-consent`: borra solo el consentimiento y deja vivos los tokens, así que una conexión se quita desde POS, que borra las dos cosas. Qué es una conexión y cómo se desconecta está en el [0029](./0029-las-conexiones-de-asistente-se-borran.md).

## Lo que ve la persona

- El nombre del asistente es el que él mismo dice. La página de permiso muestra además el dominio que lo identifica y el dominio al que vuelve, y avisa si son distintos.
- La lista de asistentes conectados de Mi Perfil muestra ese dominio bajo el nombre, por lo mismo.
- Con varias organizaciones elige una antes del permiso. El consentimiento es de esa organización, y se comprueba que la persona todavía pueda usarla.
- Las páginas no se guardan en caché, porque llevan una solicitud firmada que vence pronto. El script la devuelve con su firma (`oauth_query`) en cada llamada a Better Auth.
- El script de las páginas es un archivo del mismo origen: la política de contenido no admite scripts dentro del HTML.

## El documento de metadatos

La API descarga una URL que elige el cliente, y con ella alguien podría intentar llegar a la red interna (SSRF). El transporte por defecto (`@better-auth/cimd/node`) resuelve el dominio una vez, rechaza las direcciones que no son públicas, se conecta a la que comprobó y no sigue redirecciones. No se cambia por un `fetch` simple. Las pruebas pasan otro que no sale del proceso.

## Qué comprueba cada petición a `/mcp`

En este orden:

1. el `Host` es el de la API, contra DNS rebinding;
2. el token: firma, emisor, recurso `/mcp`, vencimiento y alcance `pos:read`. Sin uno válido responde 401, y con uno válido sin ese alcance, 403 `insufficient_scope`. Las dos respuestas dicen dónde están los metadatos;
3. el límite de la conexión ([0034](./0034-cada-entrada-de-la-api-tiene-su-limite.md));
4. el actor, con la persona y la organización del token y su membresía de hoy ([0016](./0016-el-actor-abre-el-aislamiento.md));
5. la conexión existe. Los alcances son los del token **que la conexión todavía acepta**: un token de antes de reconectar con Consultar no conserva Operar;
6. el límite de la organización.

Si falta la persona, su membresía o la conexión, la respuesta es 401 y el asistente debe conectarse otra vez, aunque el token no haya vencido. Guardar el último uso es solo informativo: si falla, queda en el registro y la petición sigue.

El servidor se crea en cada petición y acepta solo la revisión 2026-07-28 de MCP (`legacy: 'reject'`). Todo token es de una persona: no hay `client_credentials`. El de acceso dura una hora y el de refresco, 30 días.
