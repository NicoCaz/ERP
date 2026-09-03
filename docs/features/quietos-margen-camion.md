# Mercadería quieta, margen comido y carga del camión

Tipo: `feature`
Prioridad: `medium`
Status: later

**No empezar** hasta que [stock/reco](./stock-inteligente-y-recomendaciones.md), [este no pidió](./este-cliente-no-pidio.md) y [semana clima/hielo](./semana-clima-feriado-pedir-hielo.md) estén en prod **y no fabriquen llamados a las 22hs**.

Usuarios: padres, afinidad cero. Tres avisos distintos, mismo patrón de frase. No un pack “inteligencia comercial”.

## Contexto

El capital está en la góndola. Costo de compra se mueve y el precio de lista no. El chofer sale y falta mercadería de esa vuelta.

Tres dolores, tres frases. Se pueden shipear en cualquier orden **dentro de esta ficha**, cada uno un L1 chico.

## Criterios de aceptación

### 1. Mercadería quieta

- *“Fernet 750: 40 días sin vender. Quedan 18.”*
- Lista corta en inventario (filtro/tab “quietos”), no un reporte de 80 filas.
- Criterio: 0 ventas en N días (empezar 30–45) **y** `quantity > 0` **y** `isStockManaged`.
- Sin ventas nunca (stock de alta reciente < 14 días): silencio. Recién ingresado no es muerto.
- Ellos deciden oferta o dejar de reponer. El sistema no crea la oferta.

### 2. Margen comido

- *“Coca 2.25: el costo subió y la unidad gana $X. Antes ganaba $Y.”*
- Dispara cuando `Inventory.avgCost` (WAC post-compra) vs `ProductPrice` de la lista que venden deja margen claramente peor que el de hace 30 días (snapshot o comparación vs `OrderItem.unitCost` reciente).
- Un if. No modelo.
- No bloquea la venta. No cambia precios solo.
- Si no hay `avgCost` serio, silencio (número mentiroso mata confianza).

### 3. Carga del camión

- Al armar/editar hoja de ruta (`/logistica/hojas`): *“En esta vuelta suelen llevar: Coca 2.25 ×80, hielo ×40.”*
- Suma de habituales (o medianas) de los **clientes ya asignados a esa ruta/día**, no “todo el depósito”.
- Es una lista para picar en depósito **antes** de salir. No carga el camión sola. No crea pedidos.
- Stock insuficiente para esa suma → aviso rojo en esa línea (*“Hielo: hacen falta 40, hay 12”*). Reusa velocidad/stock.

## Anti-objetivos

- Empezar esta ficha mientras 1–3 del índice sigan generando llamados.
- Dashboard P&L, share of category, YoY.
- Auto-markdown de quietos, auto-update de lista de precios, auto-pick del camión.
- Repetir último pedido de cada cliente de la ruta (rechazado 2026-08-19). Habituales / mediana, no último ticket.

## Notas técnicas

- Quietos: `OrderItem` + `Inventory.quantity`. Query de “última venta por productId”.
- Margen: `Inventory.avgCost`, `ProductPrice`, compras (`StockMovement` PURCHASE). Cuidado Decimal ARS.
- Camión: `DeliveryRoute` + `Order.deliveryRouteId` + clientes de esos orders. Si la hoja se arma **antes** de los pedidos del día, usar clientes típicos de esa ruta/dow — más frágil; v1 solo si la hoja ya tiene pedidos/clientes.
- Archivos: inventario `+page.svelte`; compras/costo ya en inventory service; `routes/(app)/logistica/hojas`.
- Schema: v1 sin migración. Si margen necesita snapshot semanal de costo/precio, tabla después + migrate-before-push.

## Plan de entrega (cuando se desbloquee)

| Paso | Qué | Estimación |
| --- | --- | --- |
| 4a | Quietos en inventario | 1 día |
| 4b | Margen comido post-compra | 1–1.5 días |
| 4c | Lista de carga en hoja de ruta | 1–1.5 días |

**Estimación:** 3–4 días (cuando toque)
**Depende de:** #1–#3 en prod sin llamados 22hs. Ver [README](./README.md).
**Target:** no datar hasta desbloquear
