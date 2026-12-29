# Semana + clima/feriado: qué pedir y producir hielo

Tipo: `feature`
Prioridad: `high`
Status: pending

Usuarios: padres, afinidad cero. Un listado semanal (lunes) o al abrir inventario. Tildan. No hay mapa del clima.

## Contexto

Bebidas + hielo se mueven con calor, lluvia y feriados. Los padres ya lo saben; no lo tienen escrito **antes** de pedir al proveedor o de prender la máquina de hielo.

Hielo se **produce** (`POST /api/inventory/production`, WAC con `unitCost` ≈ $200/bolsa). Gaseosa/cerveza se **compran**. El aviso tiene que decir la acción correcta: producir ≠ pedir.

Clima sin 1–2 veranos de ventas limpias es adorno. Conservador: solo modular cantidades cuando el patrón se vio **≥ 2 veces** (ola previa o mismo feriado el año pasado). Si no hay 2 observaciones → lista de velocidad pura, sin clima.

## Criterios de aceptación

### Lista “esta semana” (una pantalla, no dashboard)

Frases del estilo:

- *“Jueves feriado. El día previo los kioscos suelen cargar más. Coca 2.25: pedir ± N (semana normal era M).”*
- *“Mañana 36°. Hoy producí hielo: la última ola vendiste N bolsas/día.”*
- *“Lluvia jueves–viernes. Hielo: no producir de más.”*

Checkboxes: **ya lo pedí** / **ya lo produje**. Fin.

- Máx ~15 líneas, ordenadas por urgencia (se acaba primero, o hielo si hay ola).
- Canal: pedir = mix B2B+compras; producir = SKU(s) de hielo (`MovementType.PRODUCTION` histórico, no un flag mágico — identificar productos que se ingresan por producción).
- Si el forecast es tibio y no hay feriado: la lista es solo velocidad de stock (mismo motor que [stock inteligente](./stock-inteligente-y-recomendaciones.md)). **No rellenar con clima inventado.**

### Hielo

- Acción = producir hoy, no “pedir hielo al mayorista”.
- Ola de calor (umbral simple, p.ej. máxima pronosticada ≥ 32°C en la ciudad del local, 1–2 días vista): sugerir batch extra vs promedio 14 días.
- Frío/lluvia: sugerir **menos** o silencio, nunca “igual”.
- Nunca sugerir producir si el aviso de stock ya dice que sobra (días de stock altos).

### Feriados

- Tabla AR del año (no scraping). Incluye puente si está en el calendario oficial.
- **Día previo, canal B2B:** kioscos cargan. Subir sugerencia de pedir vs semana tipo.
- **El feriado, canal local:** mostrador puede subir; rutas B2B a veces paran. No mezclar los dos en una sola línea.
- Sidra/Navidad, año nuevo: fechas fijas en el mismo calendario chico, no “IA de eventos”.

### Conservadurismo (no negociable)

- Multiplicador clima/feriado solo si hay ≥ 2 observaciones comparables en historial.
- Sin eso: velocidad 7/14 días, feriado como nota (“mañana feriado”) **sin** cambiar cantidades.
- Forecast fallido + sobreproducción de hielo = plata tirada y confianza muerta. Preferir quedarse corto.

## Motor (sin LLM)

- Base = `diasDeStock` / unidades 14d (feature stock).
- Clima: Open-Meteo o SMN, lat/lon del local (hardcode o `Settings.address` geocodificado una vez). Cache diario. No llamar API por cada pageview de caja.
- Features por día: `dow`, `isHoliday`, `isEveOfHoliday`, `tmax`, `rain`.
- Ajuste: comparar ventas del mismo SKU en días con `tmax` alto vs normal, mismo `dow`. Si n < 2, factor = 1.
- Output: lista `{ productId, action: 'pedir'|'producir', qty, reason }` con `reason` de una oración.

## Anti-objetivos

- Dashboard climático, radar, “índice de asado”.
- ML a 90 días, predicción de SKU exacto.
- Auto-crear orden de compra o auto-batch de producción.
- Pedirle a papá la ciudad, umbral de °C, o “sensibilidad”.
- WhatsApp automático al proveedor.
- El informe visual para administración vive aparte, en `/reportes/inteligencia`,
  para no recargar el flujo de Inventario.

## Notas técnicas

- Reusa velocidad de [stock inteligente](./stock-inteligente-y-recomendaciones.md) paso 3. **No shipear clima antes de esa velocidad.**
- Producción: `apps` inventario + `POST /api/inventory/production`. El CTA “producir” puede ir a esa pantalla con el SKU preelegido, no ejecutar el batch.
- Compras: CTA “pedir” = tildar, o ir a `/inventario/compras` con líneas sugeridas (no POST de purchase a ciegas).
- Superficie: `/inventario` (arriba) o una ruta `/inventario/esta-semana`. Preferir **arriba de inventario** para no enseñar un menú nuevo. PDF/WhatsApp interno lunes 8am es extra, no v1.
- Feriados: módulo estático `feriados-ar.ts` por año. Job de clima 1×/día (cron o on-read con cache 6h).
- Schema v1: sin migración. Si cacheamos forecast, tabla `WeatherSnapshot(date, tmax, rain)` después — migrate-before-push.
- Riesgo: SKU de hielo mal detectado si también compran hielo. Usar productos con movimientos `PRODUCTION`, no el nombre “hielo”.
- Riesgo: timezone y “mañana” = calendario local, no UTC.

**Estimación:** 3–4 días (+ espera: 8–12 semanas de ventas si el historial aún es flaco; se puede shipear la lista sin clima y prender el factor después)
**Depende de:** [stock inteligente](./stock-inteligente-y-recomendaciones.md) (velocidad). Feriados pueden ir sin clima.
**Target:** cuando se pida construirla; clima recién con historial suficiente
