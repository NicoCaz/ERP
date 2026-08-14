"""Matchea productos normalizados (Odoo) contra el catalogo SEPA para sacar el EAN/SKU."""
import csv, math, re, unicodedata
from collections import defaultdict

D = "/Volumes/Enclosure/DEV/ERP/docs/migracion-odoo/"

# palabras de envase/relleno: no aportan identidad
STOP = {
    "PET", "BOT", "BOTELLA", "BOTELLAS", "LAT", "LATA", "LATAS", "ENV", "ENVASE",
    "RET", "RETORNABLE", "DESC", "DESCARTABLE", "CJA", "CAJA", "PACK", "SIX",
    "UNIDAD", "UNIDADES", "UN", "X", "DE", "DEL", "LA", "EL", "LOS", "LAS", "Y",
    "CON", "SIN", "ML", "LT", "LTS", "L", "CC", "GR", "GRS", "G", "KG", "MT",
    "TETRA", "TETRABRIK", "BRIK", "DOYPACK", "SACHET", "POUCH", "VIDRIO",
    "CERVEZA", "GASEOSA", "AGUA", "VINO", "BEBIDA", "ALCOHOLICA", "MINERAL",
}

VOL_RE = [
    (re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:LTS?|LITROS?|LTROS?|L)\b"), 1000),
    (re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:ML|CC)\b"), 1),
]
WEIGHT_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(?:KGS?|GRS?|G)\b")


def strip_acc(s):
    return "".join(c for c in unicodedata.normalize("NFD", s.replace("Ñ", "\x00"))
                   if unicodedata.category(c) != "Mn").replace("\x00", "Ñ")


def volume(s):
    """Volumen en ml, o None."""
    s = strip_acc(s.upper())
    for rx, mult in VOL_RE:
        m = rx.search(s)
        if m:
            v = float(m.group(1).replace(",", "."))
            return round(v * mult)
    return None


def weight(s):
    m = WEIGHT_RE.search(strip_acc(s.upper()))
    if not m:
        return None
    v = float(m.group(1).replace(",", "."))
    return round(v * (1000 if re.search(r"KG", m.group(0)) else 1))


ALIAS = [
    (r"\b7\s*UP\b", "SEVENUP"),
    (r"\bSEVEN\s*UP\b", "SEVENUP"),
    (r"\bDR\.?\s*LEMON\b", "DRLEMON"),
    (r"\bDOCTOR\s*LEMON\b", "DRLEMON"),
    (r"\bH2\s*O\b", "H2O"),
    (r"\bCOCA\s*COLA\b", "COCACOLA"),
    (r"\bCOCA\b", "COCACOLA"),
    (r"\bPASO\s+(?:DE\s+)?LOS\s+TOROS\b", "PASOTOROS"),
    (r"\bVILLA\s*MANAOS\b", "VILLAMANAOS"),
    (r"\bVILLA\s+DEL\s+SUR\b", "VILLADELSUR"),
]


def tokens(s):
    s = strip_acc(s.upper())
    for rx, rep in ALIAS:
        s = re.sub(rx, rep, s)
    # saca la medida: ya se compara aparte y sus numeros ensucian los tokens
    for rx, _ in VOL_RE:
        s = rx.sub(" ", s)
    s = WEIGHT_RE.sub(" ", s)
    s = re.sub(r"[^A-Z0-9Ñ]+", " ", s)
    out = []
    for t in s.split():
        if not t or t in STOP or len(t) < 2:
            continue
        out.append(t)
    return out


# sabor/variedad: dos sabores distintos nunca son el mismo producto
FLAVORS = {
    "NARANJA", "MANZANA", "DURAZNO", "POMELO", "UVA", "PERA", "ANANA", "PIÑA",
    "LIMON", "LIMA", "FRUTILLA", "CIRUELA", "MULTIFRUTA", "MIXFRUTAL", "TROPICAL",
    "FRUTOSROJOS", "CHOCOLATE", "CAFE", "HUEVO", "MELON", "MENTA", "COCO",
    "RASPBERRY", "MANGO", "SANDIA", "WATERMELON", "GRAPEFRUIT", "TAMARINDO",
    "CITRIC", "CITRUS", "VAINILLA", "CEREZA", "MARACUYA", "BERRIES", "PINEAPPLE",
    "PASSION", "APRICOT", "COLA", "TONICA", "POMELOROSADO", "NEGRA", "ROJA",
    "RUBIA", "BLANCA", "IPA", "STOUT", "MALBEC", "CABERNET", "CHARDONNAY",
    "TORRONTES", "SYRAH", "SAUVIGNON", "ROSADO", "BONARDA",
}
FLAVOR_ALIAS = {"ANANA": "PIÑA", "PINEAPPLE": "PIÑA", "WATERMELON": "SANDIA",
                "CITRUS": "CITRIC", "BERRIES": "FRUTOSROJOS"}


def flavors(toks):
    return frozenset(FLAVOR_ALIAS.get(t, t) for t in toks if t in FLAVORS)


# variantes que son SKU distinto: si una lo dice y la otra no, no es el mismo producto
VARIANT = [
    (re.compile(r"\b(SIN ALCOHOL|S/ALCOHOL|0\.0|00)\b"), "sinalc"),
    (re.compile(r"\b(CERO|ZERO|LIGHT|FREE|SIN AZUCAR|S/AZUCAR|DIET)\b"), "cero"),
    (re.compile(r"\b(SIN GAS|S/GAS)\b"), "singas"),
    (re.compile(r"\b(CON GAS|C/GAS)\b"), "congas"),
]


def variants(s):
    s = strip_acc(s.upper())
    return frozenset(tag for rx, tag in VARIANT if rx.search(s))


JUNK_DESC = re.compile(r"^(ENVASE|EXHIBIDOR|DISC:|BOLSA DE|CAJON|CARBON|DESCUENTO|BONIF)", re.I)
# el rubro es bebidas/almacen: si la descripcion es de otro rubro, no puede ser match
NO_RUBRO = re.compile(
    r"\b(MOCHILA|JUEGO|LEGO|MUÑEC|REMERA|ZAPAT|CUADERNO|LAPIZ|PILA|CABLE|AURICULAR|"
    r"HELADERA|VENTILADOR|SILLA|COLCHON|TOALLA|SABANA|PERFUME|SHAMPOO|PAÑAL|"
    r"DESODORANTE|CREMA CORPORAL|MAQUINITA|AFEITADORA|BALON|PELOTA|GORRA|VASO |COPA |"
    r"DISCO|BICICLET|AUTO |LLAVERO|CARGADOR|AURICULARES|TELEVISOR|BANDOLERA|"
    r"BERMUDA|GABARDINA|CAMPERA|PANTALON|MEDIAS|TOALLON|ACOLCHADO|ARCO IRIS|"
    r"CORTINA|ALFOMBRA|MANTEL|REPASADOR|CARTUCHERA|BUZO|CAMISA|SHORT )", re.I)

cat = [c for c in csv.DictReader(open(D + "sepa_catalogo.csv"))
       if not JUNK_DESC.match(c["descripcion"].strip())
       and not NO_RUBRO.search(c["descripcion"])]
for c in cat:
    c["_tok"] = set(tokens(c["descripcion"]))
    # la marca ayuda pero no identifica: hay filas con marca "COCA COLA" y
    # descripcion "SPRITE PET 500 CC". Cuenta aparte y con menos peso.
    c["_mar"] = set(tokens(c["marca"])) - c["_tok"]
# descripciones sin identidad ("CERVEZA", "PIÑA X KG") generan falsos positivos
cat = [c for c in cat if len(c["_tok"]) >= 2]
for c in cat:
    c["_vol"] = volume(c["descripcion"])
    c["_w"] = weight(c["descripcion"])
    c["_var"] = variants(c["descripcion"])
    c["_fla"] = flavors(c["_tok"])

df = defaultdict(int)
for c in cat:
    for t in c["_tok"]:
        df[t] += 1
N = len(cat)
idf = {t: math.log(N / v) for t, v in df.items()}

index = defaultdict(list)
for i, c in enumerate(cat):
    for t in c["_tok"]:
        if df[t] < 4000:                     # ignora tokens ultra comunes al bloquear
            index[t].append(i)


MIN_IDF_MASS = 3.5      # suma de idf compartida minima
MIN_IDF_TOKEN = 3.0     # al menos un token compartido distintivo (marca, varietal)


def score(qt, qvol, qw, qvar, qfla, c):
    inter = qt & c["_tok"]
    inter_m = qt & c["_mar"]
    if not inter:
        return 0.0
    num = sum(idf.get(t, 0) for t in inter) + 0.4 * sum(idf.get(t, 0) for t in inter_m)
    if num < MIN_IDF_MASS or max(idf.get(t, 0) for t in inter) < MIN_IDF_TOKEN:
        return 0.0     # coincide solo en palabras genericas -> no es match
    qmass = sum(idf.get(t, 0) for t in qt) or 1
    cmass = sum(idf.get(t, 0) for t in c["_tok"]) or 1
    # asimetrico: pesa mas cubrir el nombre propio que sobren palabras en el catalogo
    s = 0.72 * (num / qmass) + 0.28 * (num / cmass)
    if qvol and c["_vol"]:
        s = s * (1.15 if qvol == c["_vol"] else 0.40)
    elif qvol and not c["_vol"]:
        s *= 0.75
    # token muy distintivo en el catalogo que el nombre no tiene: suele ser otra variedad
    extra = sum(1 for t in c["_tok"] - qt if idf.get(t, 0) >= 8.0)
    if extra:
        s *= 0.7 ** min(extra, 3)
    # sabor distinto de cada lado: es otro producto
    if qfla and c["_fla"] and not (qfla & c["_fla"]):
        s *= 0.25
    dif = qvar ^ c["_var"]
    if dif:
        s *= 0.55 ** len(dif)
    if qw and c["_w"]:
        s = s * (1.1 if qw == c["_w"] else 0.6)
    return min(s, 1.0)


# nombres agrupadores: en Odoo se cargaba sin SKU, asi que una fila como
# "SKYY SABORES" cubre varios productos reales. No tienen un EAN unico: se
# marcan para desglosar en vez de matchearlos.
GENERICO = re.compile(
    r"\b(SABORES|SABORIZADOS|SURTID[OA]S?|LICORES|VARIOS)\b"
    r"|^(BIDONES|AGUAS|CAJONES|CAJON|VINO CAJA|VINO TINTO CAJA)\b", re.I)

prods = list(csv.DictReader(open(D + "productos_normalizados.csv")))
genericos = [p["sku"] for p in prods if GENERICO.search(p["name"])]
with open(D + "genericos.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["sku", "name", "category"])
    w.writerows([[p["sku"], p["name"], p["category"]] for p in prods
                 if GENERICO.search(p["name"])])
print("genericos (no se matchean):", len(genericos))

rows = []
for p in prods:
    if GENERICO.search(p["name"]):
        continue
    qt = set(tokens(p["name"]))
    qvol, qw, qvar = volume(p["name"]), weight(p["name"]), variants(p["name"])
    qfla = flavors(qt)
    cands = set()
    for t in qt:
        cands.update(index.get(t, ()))
    ranked = sorted(((score(qt, qvol, qw, qvar, qfla, cat[i]), i) for i in cands),
                    reverse=True)[:20]
    for rank, (s, i) in enumerate([r for r in ranked if r[0] >= 0.30], 1):
        c = cat[i]
        rows.append([p["sku"], p["name"], p["category"], rank, c["ean"],
                     c["descripcion"], c["marca"], f"{s:.4f}",
                     "-" if not (qvol and c["_vol"]) else ("si" if qvol == c["_vol"] else "no")])

# candidatos: la asignacion 1-a-1 (un EAN, un producto) la hace finalize.py
with open(D + "candidatos.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["sku_actual", "name", "category", "rank", "ean", "descripcion",
                "marca", "score", "medida_coincide"])
    w.writerows(rows)

print(len(prods), "productos,", len(rows), "candidatos,",
      len({r[0] for r in rows}), "con al menos uno")
