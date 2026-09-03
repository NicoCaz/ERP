# Stock inteligente y recomendaciones al armar pedido

Tipo: `feature`
Prioridad: `high`
Status: pending

Usuarios: padres con afinidad tecnológica cero. El sistema avisa y sugiere; ellos tocan Sí o ignoran. Nunca una pantalla nueva, nunca un chat, nunca configuración de umbrales.

## Contexto

El ERP (admin.sededebebidas.com.ar) opera dos canales: **B2B** (pedido en backoffice y caja distribuidora) y **Local** (caja minorista POS).

Hoy existe `Product.minStock` (default `0`). La alerta “stock bajo” solo dispara si `minStock > 0` y `quantity < minStock`. Los padres no van a cargar umbrales → el aviso casi nunca aparece. En caja local ya se muestra `X en stock` / `(bajo)` en el buscador, pero el `(bajo)` hereda el mismo `minStock`.

Al armar un pedido, se olvidan de lo de siempre (hielo con cerveza, la Coca que ese kiosco lleva todas las semanas). Eso es llamado a las 22hs o venta incompleta.

Esta feature cubre **dos aliados en el mismo carrito**, colores distintos:

1. **Stock inteligente** — aviso del producto que **ya está** en el carrito (o se acaba al venderlo).
2. **Recomendaciones** — chips del producto que **falta** (habitual del cliente o “suele ir junto”).

Nunca auto-agrega. Nunca ofrece un producto en stock 0. Si siguen tipeando o escaneando, los chips se ignoran.

## Criterios de aceptación

### Principio UX (todas las superficies)

- Una frase o chip en la pantalla donde ya arman el pedido. Cero módulos nuevos, cero dashboards, cero settings de umbral.
- Reco: tap = entra al carrito con cantidad sugerida. No hay “aplicar sugerencias”.
- Stock: amarillo informa; rojo pregunta *“¿Seguimos?”* con Sí / sacar. El Sí **nunca bloquea** la venta.
- Productos `isStockManaged=false` (monto suelto): silencio, ni aviso ni reco.
- Máximo **3 chips** en B2B, **2 chips** en caja local. Máximo **1 aviso de stock** por producto por venta.

### Superficie A — Pedido B2B (`/ventas/pedidos/nuevo`)

- Al elegir cliente: tira *“[Cliente] suele llevar:”* con productos frecuentes que **no** están en el carrito, cantidad = mediana histórica de ese cliente para ese SKU.
- Al ir agregando: chips *“Con [X] suele ir [Y].”* (co-ocurrencia canal `DISTRIBUIDORA`).
- Si el add deja stock bajo o en 0: frase amarilla/roja debajo de esa línea del carrito.

### Superficie B — Caja distribuidora (`/caja/distribuidora`)

- Mismo comportamiento que A (cliente + carrito). Misma API. No duplicar reglas.

### Superficie C — Caja minorista (`/caja` local)

- Velocidad: no frena scanner ni Enter. Chips **debajo del buscador**, después de agregar.
- Solo co-ocurrencia canal `LOCAL`. Cantidad sugerida = 1. Sin bloque “este cliente suele” (Consumidor Final).
- Stock: misma frase en la línea del carrito; rojo no abre modal que robe el foco del teclado — texto + Sí implícito si cobran igual.

### Inventario (`/inventario`)

- Badge “se acaba” / “sin stock” calculado por **velocidad de venta**, no por `minStock` cargado a mano.
- `minStock` puede seguir existiendo como override opcional: si `minStock > 0`, se usa el más estricto entre umbral automático y `minStock`. Si `minStock = 0`, solo velocidad.

### Motor (sin LLM)

- **Habituales del cliente:** últimos ~20 pedidos `CONFIRMED`/`DELIVERED` (o status equivalentes de venta cerrada) de ese `clientId`. Producto que aparece en ≥ 40% de esos pedidos, no está en el carrito, `inventory.quantity > 0`.
- **Juntos (co-ocurrencia):** P(Y | X) en últimos 90 días, **mismo `SalesChannel`**. Y no está en el carrito. Hay stock. Ordenar por lift, no por volumen crudo (evita que Coca salga siempre).
- **Stock por velocidad:** `diasDeStock = quantity / max(unidadesVendidas7d / 7, unidadesVendidas14d / 14)`. Amarillo si ≤ 2 días y se vendió algo en esos 14 días. Rojo si esta línea deja quantity ≤ 0. Sin ventas en 14 días → no avisar (muerto no es “se acaba”).
- Canales separados: pares del kiosco ≠ pares mayoristas.

### Anti-objetivos (no construir)

- Chat “preguntale al ERP”.
- Dashboard de analítica / “inteligencia comercial”.
- Agente que arme pedidos desde WhatsApp.
- Vencimientos / lotes (no hay dato en schema).
- Auto-add al carrito.
- Panel para que papá calibre umbrales, mails o alertas.
- Reco de producto sin stock.
- Más de 3 (B2B) / 2 (local) sugerencias a la vez.
- **Repetir último pedido** (un tap = carrito de la semana pasada). Decisión 2026-08-19: los clientes **no suelen repetir**. No construir. Habituales (≥40% de pedidos) ≠ clonar el último ticket.

## Plan de entrega

| Paso | Qué shipea | Estimación | Depende de |
| --- | --- | --- | --- |
| 1 | Reco B2B: habituales del cliente + chips en `/ventas/pedidos/nuevo` y `/caja/distribuidora` | 2–3 días | — |
| 2 | Reco caja local: co-ocurrencia `LOCAL`, 2 chips bajo el buscador | 1 día | Paso 1 (reusa endpoint/servicio) |
| 3 | Stock por velocidad: aviso en add-to-cart (3 superficies) + badge en `/inventario` | 1–2 días | — (puede ir en paralelo a 2) |

Camino crítico: **paso 1 → 2**, con **3** en paralelo después de 1. Total ~4–5 días.

Métrica de muerte por aviso/chip: si en 14 días de uso real ignoran > 80%, bajar umbral o apagar esa fuente. No agregar settings.

## Notas técnicas

### Datos que ya existen

- `Product.minStock` default 0 — no depender de que lo carguen.
- `Inventory.quantity`, `Product.isStockManaged`.
- `Order.channel` (`LOCAL` | `DISTRIBUIDORA`), `Order.clientId`, `OrderItem.productId` + `quantity`.
- POS ya expone `stock` e `isLowStock` en `apps/erp-frontend/src/lib/server/pos.ts` — hay que recalcular `isLowStock` con velocidad, no solo `minStock`.
- Inventario ya pinta badge si `minStock > 0` (`apps/erp-frontend/src/routes/(app)/inventario/+page.svelte`).

### Schema

V1 **sin migración**. Todo se calcula en lectura sobre `Order` / `OrderItem` / `Inventory`. Si el query de co-ocurrencia duele, después: tabla materializada o job diario — no en el primer ship. Si hace falta schema → migrate-before-push.

### Backend (sugerido)

Un servicio de lectura, no un módulo “IA”:

- `GET /api/suggestions/order?clientId&channel&inCart[]` → `{ habituals, together }`
- `GET /api/inventory/velocity` o campo extra en listados de stock/POS: `{ daysOfStock, level: 'ok'|'low'|'out' }`

Habituales y together filtran `inCart` y `quantity > 0` server-side.

Cache corto (60–300s) OK: no hace falta real-time de pares.

### Frontend (archivos a tocar)

- `apps/erp-frontend/src/routes/(app)/ventas/pedidos/nuevo/+page.svelte` — chips + aviso de línea.
- `apps/erp-frontend/src/routes/caja/distribuidora/+page.svelte` — igual.
- `apps/erp-frontend/src/routes/caja/(local)/+page.svelte` — chips bajo buscador; no robar foco.
- `apps/erp-frontend/src/routes/(app)/inventario/+page.svelte` — badge por velocidad.
- `apps/erp-frontend/src/lib/server/pos.ts` — `isLowStock` por velocidad.
- Servicios: `b2b-sales.service.ts`, `pos.service.ts`.

Patrón UI único: barra/chips. Reco = chip neutro. Stock bajo = amarillo. Se acaba = rojo. No inventar un tercer componente de “insights”.

### Riesgos

- Co-ocurrencia por volumen crudo → siempre sugiere el SKU más vendido. Usar lift / P(Y\|X).
- Sugerir de más en B2B → sobre-stock. Conservador: habituales primero; together solo con lift alto y stock.
- Número de stock mentiroso (ajustes mal cargados) → pierden confianza para siempre. Si `Inventory` no se usa en serio, no mostrar aviso rojo.
- Caja local: cualquier modal o re-render que robe el input del scanner es un bug.

Al implementar: `/feature-build` sobre el repo `factory/output/erp`. No worktrees. Padres = criterio de UX; si hay que explicar la feature, está mal.

**Estimación:** 4–5 días (ver plan de entrega)
**Depende de:** Nueva Oferta estable en prod (no bloquea, pero no mezclar con bugs de combo/escalas)
**Siguiente:** [Este cliente no pidió](./este-cliente-no-pidio.md) → [Semana clima/feriado](./semana-clima-feriado-pedir-hielo.md). Después: [Quietos / margen / camión](./quietos-margen-camion.md). Índice: [README](./README.md).
**Target:** cuando se pida explícitamente construirla (`/feature-build`)
