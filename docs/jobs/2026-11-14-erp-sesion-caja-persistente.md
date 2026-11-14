# Sesión de caja persistente

- Slug: erp
- Lane: product
- Type: feature
- Priority: high
- Status: review
- Runner: codex
- Tier: L2
- Decision: Nico pidió que la sesión no venza durante la publicación ya autorizada de la corrección de caja.

## Acceptance Criteria

- [x] Una sesión válida de caja pasa a un JWT firmado sin `exp`; no se revive un token ya vencido.
- [x] La cookie httpOnly, sameSite=lax se renueva con cada petición válida de caja por 400 días, límite del navegador. Usar la caja mantiene abierto el acceso.
- [x] Se conserva el control de firma, usuario activo y rol actual en cada request; logout elimina la cookie.
- [x] Backoffice conserva su vencimiento normal y no renueva cookies como caja.
- [ ] Build, revisión y verificaciones de despliegue completadas.

## Handoff

- Goal: mantener abierta la sesión de caja hasta logout, sin el corte de 12 horas.
- AC: ver arriba.
- Out-of-scope: cambiar sesiones de admin, quitar verificación de usuarios o cambiar esquema.
- Repo+slug: /Volumes/Enclosure/DEV/ERP (NicoCaz/ERP) / erp.
- Lane: product
- Tier: L2
- Done-when: regresiones de sesión verificadas y cambio desplegado dentro del trabajo autorizado de caja.
- Next agent: qa (verificación de despliegue).
- Blockers: none para implementación y despliegue; login real productivo no ejercido.
- Ponytail: on

## Diseño mínimo

`signToken` conserva el vencimiento por defecto y acepta modo persistente solo desde el hook de caja. Tras verificar firma y releer el usuario, el hook emite JWT sin exp y renueva la cookie. El login existente redirige a caja, donde se aplica la persistencia; las sesiones anteriores todavía válidas se convierten en la siguiente petición. Los JWT ya vencidos exigen login una vez.

Las cookies no son eternas: se renuevan 400 días desde cada uso y pueden desaparecer al borrar datos del navegador. Fuente: https://developer.chrome.com/blog/cookie-max-age-expires

## Verificación

- `node apps/erp-frontend/scripts/check-caja-api.mjs`: PASS; pruebas de API anteriores, renovación por cada rol válido y aislamiento del backoffice.
- `node apps/erp-frontend/scripts/check-caja-session.mjs`: PASS; JWT reales con reloj adelantado diez años, token normal vence a las 12 horas, desactivación/eliminación revoca, rol se relee, firma inválida y tokens vencidos se rechazan. DB/env mockeados sin sockets.

- Integración del hook con JWT real: convierte una sesión anterior válida y logout borra la cookie persistente.
- `pnpm build`: PASS. `pnpm check`: 0 errores y 19 avisos preexistentes. `git diff --check`: PASS.

## Publicación y ajuste del smoke

- 7a7f2c0f78ad4a1d263d9ed3b27223322d22478e publicado; Dokploy done en 1,6 minutos.
- El smoke HTTP confirmó 401 JSON y detectó que el retorno directo del hook no incluía el `cookies.delete` en los headers. Se agregó `Set-Cookie` explícito a las respuestas JSON 401/403 para limpiar la cookie inválida.
- Regresiones enfocadas PASS; build PASS; check con 0 errores y los 19 avisos previos. Build local servido por HTTP confirma 401 JSON + cookie eliminada.
- Login/cobro autenticado en producción no ejercido, como en el hallazgo ya registrado.
