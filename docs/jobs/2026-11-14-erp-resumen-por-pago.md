# Resumen de ventas por tipo y forma de pago

- Slug: erp
- Lane: product
- Type: feature
- Priority: high
- Status: review
- Runner: codex
- Tier: L1
- Decision: Nico eligió «mixtas» en línea aparte; cantidad temporal sin 1 precargado según captura.

## Acceptance Criteria

- [x] Resumen compartido de caja/backoffice muestra Público y Mayorista, cada uno con Efectivo y QR / Cuenta, conteo e importe, subtotal y total general.
- [x] Tarjeta y Transferencia se discriminan cuando existen; Mixtas se cuenta una vez por venta. QR + Cuenta pertenecen al mismo grupo. Los conteos e importes suman sin duplicaciones.
- [x] Se conserva desglose real por medio de pago (incluidos componentes de mixtos), recargos, filtros de fechas/caja y diseño imprimible.
- [x] Producto temporal abre sin cantidad 1 precargada y exige entero mayor a cero.
- [x] Regresiones enfocadas, build/check y smoke visual local completados.

## Handoff

- Goal: discriminar resumen diario por tipo y pago y quitar el 1 del temporal.
- AC: ver arriba.
- Out-of-scope: cambiar precios, cobros, esquema, clasificación histórica o reglas de facturación.
- Repo+slug: /Volumes/Enclosure/DEV/ERP (NicoCaz/ERP) / erp.
- Lane: product
- Tier: L1
- Done-when: criterios verificados y resultado revisable; publicación por autorización.
- Next agent: shipper (diff revisado y validado; publicación pendiente de confirmación).
- Blockers: none.
- Ponytail: on.

## Diseño

Se reutilizan la lista de precios y los pagos ya guardados por venta. No se agregan campos duplicados. Agrupación exclusiva por venta: efectivo, QR/cuenta, tarjeta, transferencia o mixta según los medios con monto positivo. Los montos de Mixtas se conservan también en los totales por medio de pago, sin volver a sumarlos al total general. No se reclasifican ventas entre cajas ni se alteran fechas.

## Validación

- `node apps/erp-frontend/scripts/check-day-report.mjs`: PASS. Cobertura de efectivo, QR/cuenta, tarjeta con recargo, transferencia, mixtas, ceros, pagos repetidos del mismo medio, precisión a centavos y día vacío. Ejemplo solicitado: Público 19 / $145.000, Mayorista 4 / $138.000, total 23 / $283.000.
- `pnpm build`: PASS; `pnpm check`: 0 errores y los 19 avisos anteriores en 3 archivos; `git diff --check`: PASS.
- Smoke con componentes reales en Vite y fixtures sin DB: vista de 390px revisada; ticket imprimible exportado a PDF y renderizado, sin cortes. Público, Mayorista, Mixtas, conteos y montos legibles; selector de fechas e impresión conservados.
- Producto temporal: abre vacío; sin cantidad no agrega; cantidad 3 y precio $250 agrega 3 unidades por $750; al volver a abrir, cantidad vacía. Sin llamadas de cobro ni modificaciones de DB.
- Preview temporal detenido y eliminado. Artefactos de revisión local: `/tmp/erp-day-summary-print.pdf` y `/tmp/erp-day-summary-print.png` (fixtures con una venta mixta adicional).
- No hay migraciones y no se publicó todavía.
