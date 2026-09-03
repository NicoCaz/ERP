# Avisar cuando un cliente B2B no pidió

Tipo: `feature`
Prioridad: `high`
Status: pending

Usuarios: padres con afinidad tecnológica cero. El aviso aparece donde ya miran (pedidos / clientes / caja distribuidora). Ellos llaman o ignoran.

## Contexto

Kioscos y mayoristas tienen día típico (los Pérez los martes). Cuando un martes no piden, hoy vive en la cabeza. Se pasa → venta perdida o llamado a las 22hs.

**No es “repetir último pedido”.** Decisión 2026-08-19: no suelen repetir. Este aviso es “faltó el cliente”, no “cloná el ticket de la semana pasada”. El carrito no se llena solo.

## Criterios de aceptación

- Lista corta (máx ~7) en el día, canal `DISTRIBUIDORA` solamente. Consumidor Final / caja local: silencio.
- Frase: *“Los Pérez suelen pedir los martes. Hoy no. ¿Los llamamos?”*
- Botón **Llamar** / **WhatsApp** usa `Client.phone`. Si no hay teléfono: solo el aviso, sin botón muerto.
- **No** arma un pedido. **No** pega el último `Order` en el carrito. Pista opcional (una línea, no carrito): *“Suelen llevar Coca 2.25, hielo”* — habituales ≥40%, igual motor que [recomendaciones](./stock-inteligente-y-recomendaciones.md), no el último ticket.
- Si ya hay pedido `PENDING`/`CONFIRMED`/`DELIVERED` de ese cliente **hoy** → sale de la lista.
- Si hoy es feriado nacional AR y ese cliente no suele pedir feriados → silencio (no spamear el 9 de julio).
- Cliente sin patrón claro (no hay día de semana con ≥ 3 pedidos en las últimas 8 semanas, o el día más frecuente < 40% de sus pedidos) → no entra. Mejor silencio que falso positivo.
- Cliente inactivo (0 pedidos en 30 días) → no es “se olvidó hoy”; es otro problema. Fuera de esta feature.
- Tildar **Ya hablé** / **No molestar esta semana** esconde a ese cliente hasta el próximo ciclo (localStorage o flag diario alcanza en v1). No hace falta ABM de “alertas”.

### Dónde se ve

- Arriba de `/ventas/pedidos` (lista de pedidos) al arrancar el día. No un módulo “CRM”.
- Opcional: misma tira en `/caja/distribuidora` si todavía no eligieron cliente.
- No en caja local.

## Motor (sin LLM)

- Ventas cerradas: `Order.status` in `CONFIRMED`, `DELIVERED` (definir si `PENDING` cuenta como “ya pidió hoy”: **sí** — no llamar si hay pedido cargado).
- Para cada cliente activo B2B: histograma de `EXTRACT(DOW FROM createdAt)` en últimas 8 semanas.
- Día típico = dow con más pedidos, si `count(dow) >= 3` y `count(dow) / total >= 0.40`.
- Aviso si: hoy = día típico, hora local ≥ 11:00 (dar margen a que pidan a la mañana), y no hay pedido hoy.
- Timezone: America/Argentina (definir ciudad del local; no UTC).

## Anti-objetivos

- Prefill / clonar último pedido.
- Mail, cron que spamea WhatsApp solo, agente que escribe al cliente.
- “Clientes en riesgo” dashboard.
- Configurar día típico a mano. Si el patrón no sale de los datos, no existe.

## Notas técnicas

- `Client.phone`, `Order.clientId`, `Order.createdAt`, `Order.channel = DISTRIBUIDORA`, `Order.status`.
- Feriados: misma tabla chica que [semana clima/feriado](./semana-clima-feriado-pedir-hielo.md) cuando exista; v1 puede hardcodear feriados AR del año.
- Endpoint sugerido: `GET /api/suggestions/missing-orders?date=today` → `{ clientId, name, phone, typicalDow, habitualNames[] }`.
- Frontend: `apps/erp-frontend/src/routes/(app)/ventas/pedidos/+page.svelte`; opcional `caja/distribuidora/+page.svelte`.
- Schema v1: **sin migración**. “Ya hablé” puede ser cookie/día o tabla `ClientNudge` después si hace falta persistir entre dispositivos.
- Riesgo: llamar al que ya pidió por teléfono y el pedido se carga a la tarde. Por eso el corte 11:00 y el escape “Ya hablé”. Falso positivo duele más que silencio.

**Estimación:** 2 días
**Depende de:** no bloquea; reusa habituales si #1 ya está
**Target:** después de [stock y recomendaciones](./stock-inteligente-y-recomendaciones.md), cuando se pida construirla
