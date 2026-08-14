"""Desglosa las lineas genericas de SKYY y SMIRNOFF en sus sabores reales (con EAN).

La fila generica se conserva SIN sku (Product.sku es opcional y unico);
cada sabor entra como producto nuevo con sku = EAN.
"""
import csv, re

D = "/Volumes/Enclosure/DEV/ERP/docs/migracion-odoo/"

# sabor tal como aparece en SEPA -> nombre que usamos nosotros
SABOR = [
    (r"RASP?E?BERRY|RASPBERRY", "RASPBERRY"),
    (r"COSMIC", "COSMIC"),
    (r"APRICOT", "DAMASCO"),
    (r"PINN?EAPPLE", "PIÑA"),
    (r"BLOOD ORANGE", "NARANJA SANGRE"),
    (r"PASSION FRUIT", "MARACUYA"),
    (r"GREEN\s?APPLE", "MANZANA VERDE"),
    (r"TAMARINDO", "TAMARINDO"),
    (r"WATERMELON", "SANDIA"),
    (r"TROPICAL FRUITS", "TROPICAL"),
    (r"RED BERRIES", "FRUTOS ROJOS"),
    (r"GRAPEFRUIT & LIME|RUBY POMELO Y LIMA", "POMELO Y LIMA"),
    (r"RUBY ORANGE Y LIME", "NARANJA Y LIMA"),
    (r"TANGERINE & LEMON", "MANDARINA Y LIMON"),
    (r"NARA LIMA", "NARANJA Y LIMA"),
    (r"ICE ORIGINAL|\bICE\b(?!.*(GREEN|RED))", "ICE ORIGINAL"),
    (r"REGULAR|TRIPLE DESTILLED|SMIRNOFF 21|SKYY \d", "COMUN"),
]
VOL = [(re.compile(r"(\d+)\s*(?:CM3|CC|ML)"), 1), (re.compile(r"(\d+(?:[.,]\d+)?)\s*LT?S?\b"), 1000)]

# minimo de sucursales: filtra EANs raros o mal cargados por un solo comercio
MIN_SUC = 50

cat = list(csv.DictReader(open(D + "sepa_catalogo.csv")))
prev = list(csv.DictReader(open(D + "productos_con_ean.csv")))
usados = {r["ean_sepa"] for r in prev if r["ean_sepa"]}
nombres = {r["name"] for r in prev}


def volumen(s):
    for rx, mult in VOL:
        m = rx.search(s.upper())
        if m:
            return round(float(m.group(1).replace(",", ".")) * mult)
    return None


def sabor(desc):
    for rx, nombre in SABOR:
        if re.search(rx, desc, re.I):
            return nombre
    return None


# sinonimos: la fila vieja puede decir MANZANA y el catalogo GREEN APPLE
SINONIMO = {"DAMASCO": "DAMASCO", "APRICOT": "DAMASCO",
            "PIÑA": "PIÑA", "PINEAPPLE": "PIÑA", "ANANA": "PIÑA",
            "MANZANA VERDE": "MANZANA", "MANZANA": "MANZANA", "GREEN APPLE": "MANZANA",
            "SANDIA": "SANDIA", "WATERMELON": "SANDIA",
            "NARANJA SANGRE": "NARANJA SANGRE", "BLOOD ORANGE": "NARANJA SANGRE",
            "MARACUYA": "MARACUYA", "PASSION": "MARACUYA", "PASSION FRUIT": "MARACUYA",
            "RASPBERRY": "RASPBERRY", "FRAMBUESA": "RASPBERRY",
            "TAMARINDO": "TAMARINDO", "COSMIC": "COSMIC", "TROPICAL": "TROPICAL",
            "FRUTOS ROJOS": "FRUTOS ROJOS", "RED BERRIES": "FRUTOS ROJOS",
            "ICE ORIGINAL": "ICE", "ICE": "ICE", "COMUN": "COMUN", "VODKA": "COMUN"}


def canon(s):
    return SINONIMO.get(s, s)


# filas mias de estas marcas, indexadas por (marca, sabor, volumen)
sin_ean, con_ean = {}, {}
for r in prev:
    if r["confianza"] == "generico":
        continue
    m = re.match(r"^(SKYY|SMIRNOFF)\b(.*)$", r["name"])
    if not m:
        continue
    resto = m.group(2).strip()
    v = volumen(resto)
    sab = canon(re.sub(r"\d+\s*(ML|L)\b", "", resto).strip()) if resto else ""
    (con_ean if r["ean_sepa"] else sin_ean).setdefault((m.group(1), sab, v), r["name"])


def existente_para(marca, sab, vol):
    """(nombre, ya_tiene_ean) de la fila propia equivalente, si existe."""
    k = (marca, canon(sab), vol)
    if k in sin_ean:
        return sin_ean[k], False
    if k in con_ean:
        return con_ean[k], True
    return "", False


filas = []
for marca, categoria in [("SKYY", "Bebidas blancas y whisky"),
                         ("SMIRNOFF", "Bebidas blancas y whisky")]:
    hits = [c for c in cat
            if re.search(rf"\b{marca}\b", c["descripcion"] + " " + c["marca"], re.I)
            and int(c["n_sucursales"]) >= MIN_SUC]
    mejor = {}
    for c in hits:
        s, v = sabor(c["descripcion"]), volumen(c["descripcion"])
        if not s or not v:
            continue
        # mismo sabor y envase con varios EAN (distinto importador): el mas difundido
        k = (s, v)
        if k not in mejor or int(c["n_sucursales"]) > int(mejor[k]["n_sucursales"]):
            mejor[k] = c
    for (s, v), c in sorted(mejor.items()):
        nombre = f"{marca} {s} {v}ML" if v < 1000 else f"{marca} {s} {v/1000:g}L"
        existente, ya_tiene = existente_para(marca, s, v)
        if c["ean"] in usados or ya_tiene:
            estado, destino = "ya existe", existente
        elif existente:
            # ya tenes la fila (con otro nombre): le ponemos el EAN, no duplicamos
            estado, destino = "completar", existente
        else:
            estado, destino = "nuevo", ""
        filas.append({
            "sku": c["ean"], "name": nombre, "category": categoria,
            "barcode": c["ean"], "descripcion_sepa": c["descripcion"],
            "n_sucursales": c["n_sucursales"],
            "estado": estado, "producto_existente": destino,
        })

with open(D + "desglose_skyy_smirnoff.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=["sku", "name", "category", "barcode",
                                      "descripcion_sepa", "n_sucursales", "estado",
                                      "producto_existente"])
    w.writeheader()
    w.writerows(filas)

nuevos = [r for r in filas if r["estado"] == "nuevo"]

# genericas de estas dos marcas: quedan sin sku
GEN = [r["name"] for r in csv.DictReader(open(D + "genericos.csv"))
       if re.match(r"^(SKYY|SMIRNOFF)\b", r["name"])]


def q(v):
    return "NULL" if not v else "'" + v.replace("'", "''") + "'"


L = ["-- Desglose de las lineas genericas SKYY / SMIRNOFF en sabores con EAN.",
     "-- Las genericas quedan con sku NULL (requiere la migracion 20260814120000_sku_optional).",
     "BEGIN;", "", "-- 1) las genericas pierden el sku (siguen existiendo como linea de venta)"]
for n in GEN:
    L.append(f'UPDATE "Product" SET sku = NULL WHERE name = {q(n)};')

L += ["", "-- 2) filas que ya existen con otro nombre: solo les cargamos el EAN"]
for r in [x for x in filas if x["estado"] == "completar"]:
    L.append(f'UPDATE "Product" SET sku = {q(r["sku"])}, barcode = {q(r["barcode"])} '
             f'WHERE name = {q(r["producto_existente"])} AND sku IS DISTINCT FROM {q(r["sku"])};')

L += ["", "-- 3) alta de los sabores que no tenias cargados"]
for r in nuevos:
    L.append('INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") '
             f'SELECT {q(r["sku"])}, {q(r["name"])}, {q(r["barcode"])}, c.id, \'unidad\', now() '
             f'FROM "Category" c WHERE c.name = {q(r["category"])} '
             f'AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = {q(r["name"])} '
             f'OR sku = {q(r["sku"])});')
L += ["", "COMMIT;"]
open(D + "desglose_skyy_smirnoff.sql", "w").write("\n".join(L) + "\n")

print(f"{len(filas)} sabores detectados — {len(nuevos)} nuevos, "
      f"{len(filas) - len(nuevos)} ya estaban")
print("genericas a dejar sin sku:", GEN)
