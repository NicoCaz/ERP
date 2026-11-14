# Confirmación de venta recibe HTML — bugfix

- Slug: erp
- Lane: incident
- Type: bug
- Priority: high
- Status: review
- Runner: codex
- Tier: L2
- Decision: publicación autorizada por Nico el 2026-11-14 (respuesta: «si»).
- Base URL: https://caja.sededebebidas.com.ar

## Repro y evidencia

La captura muestra `Unexpected token '<', '<!doctype' ... is not valid JSON` al confirmar una venta en efectivo. El 2026-11-14 un POST sin cookie a `/caja/api/pos/sales` terminó en `/caja/login`, HTTP 200, `text/html`. `cajaApi` intenta parsear como JSON toda respuesta 2xx. La sesión JWT vence por defecto a las 12 horas aunque la cookie dure siete días. Además, el guard de distribuidora redirige las APIs compartidas a su página HTML.

## Acceptance Criteria

- [x] Las APIs de caja responden 401 JSON si falta o vence la sesión, sin ejecutar la venta.
- [x] Un cajero de distribuidora puede alcanzar las APIs compartidas conservando los límites de navegación de páginas.
- [x] El cliente muestra un mensaje útil ante sesión vencida o HTML inesperado; no reintenta POST ni limpia el carrito ante error.
- [x] Pruebas enfocadas y compilación pasan, sin cambiar esquema ni escribir ventas de prueba en producción.

## Handoff

- Goal: eliminar el fallo de JSON al confirmar ventas de caja.
- AC: ver arriba.
- Out-of-scope: cambiar vencimientos, precios, facturación o datos productivos.
- Repo+slug: /Volumes/Enclosure/DEV/ERP (NicoCaz/ERP) / erp.
- Lane: incident
- Tier: L2
- Done-when: regresión verificada localmente y corrección lista para revisión; despliegue con confirmación.
- Next agent: qa (verificación del despliegue autorizado).
- Blockers: none para publicar. Cobro autenticado real no probado en producción; hallazgo abierto para seguimiento.
- Ponytail: on

## Plan

1. Corregir guard de APIs y negociar JSON en el cliente compartido.
2. Cubrir sesión ausente/expirada, roles y respuestas no JSON sin conexiones DB.
3. Verificar build y revisar diff; solicitar publicación solo con resultado concreto.

## Validación

- `node apps/erp-frontend/scripts/check-caja-api.mjs`: PASS; auth y DB mockeadas, sesiones inválidas no llegan al handler de ventas, roles compartidos y redirects de páginas preservados, mensajes del servidor conservados, HTML controlado, sin reintentos de POST.
- `pnpm build`: PASS.
- `pnpm check`: 0 errores; 19 avisos en 3 archivos ajenos al cambio.
- Build de adapter-node levantado en localhost con credenciales ficticias: GET/POST sin sesión a ventas devolvieron 401 JSON sin redirección; página `/caja` siguió redirigiendo al login.
- `git diff --check`: PASS.
- Segunda captura: $358.250 ingresados frente a $358.250,30 de total bloquea correctamente por $0,30; no se alteró la validación de efectivo.
- Publicación autorizada; no se registraron ventas reales. No hay migraciones.
