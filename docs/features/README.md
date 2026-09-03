# Aliado operativo (padres, afinidad cero)

Índice de features de aviso/sugerencia en el ERP. No es un producto de IA: el sistema tira una frase en la pantalla que ya usan.

Principio: una frase + un número + un botón. Si hay que explicar la feature, está mal.

**Rechazado (2026-08-19):** repetir último pedido. Los clientes no suelen repetir.

## Plan de entrega

| # | Archivo | Prioridad | Status | Estimación | Depende de |
| --- | --- | --- | --- | --- | --- |
| 1 | [Stock inteligente y recomendaciones](./stock-inteligente-y-recomendaciones.md) | high | pending | 4–5 días | — |
| 2 | [Este cliente no pidió](./este-cliente-no-pidio.md) | high | pending | 2 días | #1 ayuda (habituales), no bloquea |
| 3 | [Semana + clima/feriado: qué pedir / producir hielo](./semana-clima-feriado-pedir-hielo.md) | high | pending | 3–4 días | #1 paso 3 (velocidad de stock). Mejor con 8–12 semanas de ventas limpias |
| 4 | [Quietos / margen / camión](./quietos-margen-camion.md) | medium | later | 3–4 días | #1–#3 en prod **sin** fabricar llamados a las 22hs |

Camino crítico #1 → #2 → #3. **#4 no se empieza** hasta que 1–3 no generen llamados.

Métrica de muerte por aviso: si en 14 días ignoran > 80%, se apaga esa fuente. No se agrega panel de settings.
