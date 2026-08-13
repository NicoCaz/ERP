# Feature Spec: Catálogo Público + Pedidos por WhatsApp

## Propósito

Catálogo online de solo lectura para que los clientes vean productos, precios (lista Local), fotos y puedan armar un pedido que se envía por WhatsApp al negocio. No es un e-commerce con checkout; es una vitrina digital con deep link a WhatsApp.

## Estado: Scaffold / Próxima iteración

Esta spec define el diseño. La implementación mínima es:
- Endpoint público `GET /api/public/catalog` que retorna productos activos con precio Local, imagen, stock disponible.
- Ruta o app `catalog-frontend` (o `/catalogo` público en una app existente) con grid de productos, buscador, y botón "Pedir por WhatsApp" que arma un `https://wa.me/{WHATSAPP_NUMBER}?text=...` con los items seleccionados.
- El número de WhatsApp se configura en `Settings.whatsappNumber`.

## API

| Método | Ruta | Auth | Descripción |
|--------|------|------|-------------|
| `GET` | `/api/public/catalog` | Público | Productos activos con precio Local, imagen, stock |
| `GET` | `/api/public/catalog/:id` | Público | Detalle de producto |

## Modelo

No requiere modelos nuevos. Usa `Product`, `ProductPrice` (tier Local), `Inventory`.

## UX

- Grid responsivo de tarjetas: foto, nombre, precio, botón "Agregar"
- Carrito liviano (solo en memoria, sin persistencia)
- Botón "Pedir por WhatsApp" genera deep link con texto formateado:
  ```
  Hola! Quiero pedir:
  - 2x Coca Cola 2.25L ($XXXX)
  - 1x Fernet Branca 750ml ($XXXX)
  Total estimado: $XXXX
  ```

## Configuración

- `Settings.whatsappNumber`: número con código de país (ej: `5492235551234`)
- Si no está configurado, el botón de WhatsApp no se muestra.
