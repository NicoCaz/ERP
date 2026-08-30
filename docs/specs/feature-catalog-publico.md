# Feature Spec: Catálogo Público + Pedidos por WhatsApp

## Estado: ❌ NO IMPLEMENTADO

Spec de diseño. **Nada de esto existe en el código todavía.** Lo único que hay es
`Settings.whatsappNumber`, que se puede cargar desde `/configuracion` y hoy no lo
lee nadie.

No existen: la ruta pública, el endpoint, ni la pantalla. Toda la app está detrás
del login (`hooks.server.ts` redirige cualquier ruta que no sea `/login`,
`/logout`, `/caja/login` o `/caja/logout`).

---

## Propósito

Catálogo online de solo lectura para que los clientes vean productos, precios de
la lista **Local**, fotos, y armen un pedido que se manda por WhatsApp al negocio.
No es un e-commerce con checkout: es una vitrina con deep link.

---

## Diseño propuesto

### Ruta

Una ruta pública nueva en la app, por ejemplo `/tienda` (no `/catalogo`, que ya
es el ABM del backoffice). Requiere **agregarla a la lista de rutas públicas de
`hooks.server.ts`**, o queda detrás del login como todo lo demás.

Ojo con el ruteo por host: hoy `caja.*` solo sirve `/caja/*` y `admin.*` sirve el
resto. Un catálogo público probablemente quiera su propio hostname, y eso es otra
rama en `hooks.server.ts`.

### Datos

Sin modelos nuevos. Usa `Product` (activos, con `imageUrl`), `ProductPrice` del
tier default y `Inventory` para el stock.

Se puede resolver con un `+page.server.ts` — el `load` llama a
`catalogService.getProducts` directo, como el resto del backoffice. **No hace
falta un endpoint REST** salvo que el catálogo lo consuma algo externo.

### UX

- Grid responsivo: foto, nombre, precio, botón "Agregar"
- Carrito liviano en memoria, sin persistencia ni usuario
- Botón "Pedir por WhatsApp" que arma el deep link:

```
https://wa.me/{whatsappNumber}?text=...

Hola! Quiero pedir:
- 2x Coca Cola 2.25L ($XXXX)
- 1x Fernet Branca 750ml ($XXXX)
Total estimado: $XXXX
```

### Configuración

- `Settings.whatsappNumber` — número con código de país (ej. `5492235551234`).
- Sin número cargado, el botón no se muestra.

---

## A decidir antes de implementar

1. **¿Muestra stock?** Mostrar "sin stock" en público expone información del
   depósito y se desactualiza al instante. Quizás solo ocultar los productos sin stock.
2. **¿Qué precio?** La lista Local es la minorista. Publicarla fija el precio de
   mostrador por escrito.
3. **Hostname y SEO.** Es la única superficie pública del sistema: necesita su
   propio host, y decidir si se indexa (hoy `static/robots.txt` aplica a todo).
4. **Rate limiting.** Sería el primer endpoint sin auth de la app.
