import csv, re, unicodedata
from collections import defaultdict

D = "/private/tmp/claude-501/-Volumes-Enclosure-DEV-ERP/d552151c-43f1-40b0-b0c8-66272aacccb3/scratchpad/"

# ---------- productos ----------

# filas que no son productos (pseudo-articulos de caja, tests, precios tipeados como nombre)
JUNK_EXACT = {
    "TEST", "JNKDKJGN", "VARIOS", "SALDO", "SALDO A FAVOR", "RECARGO", "REDONDEO",
    "PAGO CON CUENTA", "PAGO EN EFECTIVO", "TRANSFERENCIA", "VENTAS CTA",
    "VENTAS CTA CAJA 2", "VENTAS EFECTIVO", "VENTA EFECTIVO CAJA 2",
    "VENTA MAYORISTA CAJAS", "PRESUPUESTO", "DEUDA", "OYT", "MANO", "SHOT",
    "CAJONES", "CAJON BRAHMA", "TERMO", "150", "1890", "COC", "TERM", "DON",
    "CAMP", "BIDO", "BRAHM", "COSEC", "SMIR", "BAUN", "MOSTER", "MONSTER", "PALRMO",
    "BRAHM,", "ESTANCIA MENDOZA MALBEC3", "ESTANCIA MENDOZA MALBEC6",
    "GIN GORDONS LATA6", "AIME", "DADA", "JAGGER", "KILKA", "KILLKA",
    "DEL PICO", "SALTA", "NAMPE", "MAPLE", "LOBO",
}

# typos / variantes -> forma canonica (se aplica al nombre normalizado completo)
FIX_TOKENS = [
    (r"\bWORKER\b", "WOLKER"),
    (r"\bJAMENSON\b", "JAMESON"),
    (r"\bBEEFETER\b", "BEEFEATER"),
    (r"\bBALLANTINE\b", "BALLANTINES"),
    (r"\bBLENDER(S)?\b", "BLENDERS"),
    (r"\bGLOUSERTER\b", "GLOUCESTER"),
    (r"\bPETACAS?\b", "PETACA"),
    (r"\bPATACA\b", "PETACA"),
    (r"\bCOGNA[CG]?\b", "COÑAC"),
    (r"\bCOÑA[CG]?\b", "COÑAC"),
    (r"\bRASTBERRY\b", "RASPBERRY"),
    (r"\bRASBERRY\b", "RASPBERRY"),
    (r"\bWILD BERRI\b", "WILD BERRIES"),
    (r"\bWILL BERRIES\b", "WILD BERRIES"),
    (r"\bDURASNO\b", "DURAZNO"),
    (r"\bCHARDONE?Y\b", "CHARDONNAY"),
    (r"\bCHARDONNEY\b", "CHARDONNAY"),
    (r"\bCHARDONAY\b", "CHARDONNAY"),
    (r"\bSOUVIGNON\b", "SAUVIGNON"),
    (r"\bSYRAN\b", "SYRAH"),
    (r"\bTORRONTES\b", "TORRONTES"),
    (r"\bMALBRC\b", "MALBEC"),
    (r"\bSMIRNOF\b", "SMIRNOFF"),
    (r"\bSKYY\b", "SKYY"),
    (r"\bFREZZE\b", "FRIZZE"),
    (r"\bLUIGUI BOSCA\b", "LUIGI BOSCA"),
    (r"\bDOREGO\b", "DORREGO"),
    (r"\bESTIVA 1\b", "ESTIBA I"),
    (r"\bBRAHAMA\b", "BRAHMA"),
    (r"\bSTELA\b", "STELLA"),
    (r"\bMESCLA\b", "MEZCLA"),
    (r"\bCANUELAS\b", "CAÑUELAS"),
    (r"\bENCENDODOR\b", "ENCENDEDOR"),
    (r"\bHIGENICO\b", "HIGIENICO"),
    (r"\bSABORISADA\b", "SABORIZADA"),
    (r"\bTAMARID\b", "TAMARINDO"),
    (r"\bTAKY\b", "TAKIS"),
    (r"\bMOUTIER\b", "MONTIER"),
    (r"\bVILLAMANAOS\b", "VILLA MANAOS"),
    (r"\bTORCORNAL\b", "TORCONAL"),
    (r"\bMOSTER\b", "MONSTER"),
    (r"\bSEVEN UP\b", "7 UP"),
    (r"\b7UP\b", "7 UP"),
    (r"\bDR\.? LEMON\b", "DR LEMON"),
    (r"\bDOCTOR LEMON\b", "DR LEMON"),
    (r"\bOO\b", "00"),
    (r"\bRU\b$", "RUBIA"),
    (r"\bBLENDS?\b", "BLEND"),
    (r"\bSKY\b", "SKYY"),
    (r"\bPATAGONI\b", "PATAGONIA"),
    (r"\bVILLA DE SUR\b", "VILLA DEL SUR"),
    (r"\bALTO HORMIGA\b", "ALTOS LAS HORMIGAS"),
    (r"\bBENJAMIN\b", "BENJAMIN"),
    (r"\bTIA MARIA\b", "TIA MARIA"),
]

# unidades: [regex, reemplazo]
UNITS = [
    (r"\b3/4\b", "750ML"),
    (r"\b(\d),(\d)\s*(?:L|LTS?|LTRO?)\b", r"\1.\2L"),
    (r"\b(\d+)\s*CC\b", r"\1ML"),
    (r"\b(\d+)\s*ML\b", r"\1ML"),
    (r"\b(\d+)\s*MT\b", r"\1M"),
    (r"\b(\d+)\s*GRS?\b", r"\1G"),
    (r"\b(\d+)\s*G\b", r"\1G"),
    (r"\b(\d+)\s*KG\b", r"\1KG"),
    (r"\b1[.,]?250\b", "1.25L"),
    (r"\b1[.,]?500\b", "1.5L"),
    (r"\b1[.,]?750\s*LT?R?O?\b", "1.75L"),
    (r"\b2[.,]?250\b", "2.25L"),
    (r"\b2[.,]?450\b", "2.45L"),
    (r"\b3000\s*LT\b", "3L"),
    (r"\b(\d+)\s*(?:LITROS?|LTROS?|LTRS?|LTRO|LTS?|L)\b", r"\1L"),
    (r"\b2\.000\b", "2L"),
    # solo envases conocidos -> ML (evita tocar "100 PIPERS", "361", "369")
    (r"\b(250|265|275|300|330|354|375|410|450|454|473|500|520|600|700|710|750|900)\b(?!\s*(?:ML|G|L|KG|M))", r"\1ML"),
]

CATEGORIES = [
    ("Cervezas", r"\b(QUILMES|BRAHMA|STELLA|HEINEKEN|CORONA|PATAGONIA|ANDES|IMPERIAL|SCHNEIDER|MILLER|BUDWEISER|AMSTEL|ISENBECK|PALERMO|BRISTOL|KILSEN|ZEUS|REWEN|BOXER|IPA|LAGER|PALE ALE|BOCK|STOUT|WEISSE|PILSENER|APA)\b"),
    ("Vinos", r"\b(MALBEC|CABERNET|CHARDONNAY|SAUVIGNON|SYRAH|TORRONTES|BONARDA|BLEND|TINTO|BLANCO DULCE|BLANCO SECO|ROSADO|COSECHA TARDIA|VINO|MOSCATO|SEMILLON|RESERVA)\b"),
    ("Espumantes y sidras", r"\b(CHANDON|MUMM|BARON B|EXTRA BRUT|FEDERICO DE ALVEAR|FEDERICO ALVEAR|SIDRA|LA FARRUCA)\b"),
    ("Aperitivos y licores", r"\b(FERNET|BRANCA|CAMPARI|CYNAR|GANCIA|CINZANO|MARTINI|CARPANO|APEROL|AMARGO|AMARULA|BAILEYS|SHERIDAN|LICOR|BOLS|PETERS|PETER|CUSENIER|TRES PLUMAS|TIA MARIA|MALIBU|FRESITA|COÑAC|CAÑA|PUTRUELE)\b"),
    ("Bebidas blancas y whisky", r"\b(WHISKY|VODKA|GIN|RON|TEQUILA|CACHACA|ABSOLUT|SMIRNOFF|SKYY|SERNOVA|WOLKER|JAMESON|JACK DANIELS|RED LABEL|BLACK LABEL|DOUBLE BLACK|BALLANTINES|OLD SMUGGLER|VAT 69|J & B|J Y B|100 PIPERS|BOMBAY|GORDONS|BURNETTS|BRIGHTON|MERLE|BEEFEATER|HAVANA|BACARDI|BLENDERS|GLOUCESTER|DOBLE V|NEW STYLE|PETACA|CABALLITO BLANCO|JOSE CUERVO|CUERNAVACA)\b"),
    ("Listos para tomar", r"\b(DR LEMON|FRIZZE|SMIRNOFF ICE|APEROL SPRITZ|SPRITZ)\b"),
    ("Energizantes", r"\b(SPEED|MONSTER|RED BULL|GATORADE|POWERADE)\b"),
    ("Gaseosas", r"\b(COCA|PEPSI|SPRITE|FANTA|7 UP|MIRINDA|MANAOS|CUNNINGTON|SCHWEPPES|PASO DE LOS TOROS|PASO LOS TOROS|CRUSH|TONICA|BRIO|SODA|PLACER|GOLDEN SAFI|CITRIC)\b"),
    ("Aguas", r"\b(AGUAS?|VILLA DEL SUR|VILLAVICENCIO|GLACIAR|ECO|NESTLE|PUREZA DE LA SIERRA|SIERRA DE LOS PADRES|BIDONES|VILLA MANAOS|H2O|CELLIER)\b"),
    ("Jugos e isotonicas", r"\b(BAGGIO|CEPITA|LEVITE|AQUARIUS|TERMA|TERMAS|JUGO|CLIGHT|TANG|BIOFRUT|PULPA|ZUMUVA|NEW AGE|TUTTI|CLERICO)\b"),
    ("Snacks y golosinas", r"\b(PAPAS|MANI|PEHUAMAR|MAICITOS|KRANCHITOS|KRACHITOS|PALITOS|TAKIS|CHOCOLATE|BON O BON|ALFAJOR|CHUPETIN|GOMITAS|BARRA|BARRITA|RUEDITAS|PLATO VOLADOR|GALLETITAS|BUDIN|PAN DULCE|MEDIATARDE|SALAMIN|GRANIX|CEREAL|BATATAS|HAMBURGUESAS|PAN DE PAPA|VASOS|SNACK)\b"),
    ("Almacen", r"\b(ACEITE|ARROZ|AZUCAR|MERMELADA|PURE|TOMATE|MAYONESA|VINAGRE|CELUSAL|SAL|TE |TARAGUI|TALLARINES|ACEITUNAS|HUEVOS|MANTECA|HIELO)\b"),
    ("Limpieza y perfumeria", r"\b(PAPEL HIGIENICO|ROLLO COCINA|JABON|REXONA|ODORONO|HIGIENOL)\b"),
    ("Cigarrillos y accesorios", r"\b(CIGARRILLOS|CIGARROS|MARLBORO|BOLD|RED POINT|REDPOINT|ENCENDEDOR)\b"),
    # bodegas / marcas de vino sin varietal en el nombre
    ("Vinos", r"\b(ABEL MICHEL|ABRASADO|ACONCAGUA|ALAMBRADO|ALAMOS|ALTOS LAS HORMIGAS|AMALAYA|BALBO|BAUTISMO|BRAVI|BRAVIO|BUHERO|CAFAYATE|CANCILLER|CHABONA|CHACABUCO|COLON|CONCILIO|CORDERO CON PIEL DE LOBO|D\.V CATENA|DADA|DILEMA|DON DAVID|DON VALENTIN|ELEMENTOS|ERRANTE|ESCONDIDO|ESCORIHUELA|ESMERALDA|ESTIBA|FAMILIA GASCON|FINCA|FOND DE CAVE|FERNANDITO|FRNANDITO|LA COLINA|LA FELIZ|LAS PERDICES|LATITUD 33|LOPEZ|LOS ARBOLES|LUIGI BOSCA|MARTIN FIERRO|MONTIER|NAUFRAGO|NICASIA|NO TAN SANTOS|OTRO LOCO MAS|RINCON FAMOSO|RUTINI|SAINT FELICIEN|SAN FELIPE|SAN TELMO|SUTER|TERMIDOR|TORO|TRIVENTO|TRUMPETER|UXMAL|VASCO VIEJO|WIERQUER|EMILIA|PORTILLO|SANTA JULIA|TRAPICHE|SALENTEIN|CIRCUS|QUARA|CALLIA|LOLA|MARLO|ALARIS|ALMA MORA|ALTOS DEL PLATA|BENJAMIN|ESTANCIA MENDOZA|SEXIFISH|CONEJO VERDE|TORCONAL|REWEN|ZUMUVA|MOSCATO|NAVARRO CORREA|25 LAGUNAS|1890|361|369)\b"),
    ("Bebidas blancas y whisky", r"\b(SKYY|MALIBU|TIA MARIA|VODKA|GIN)\b"),
    ("Aguas", r"\b(SOLDAN|SALDAN|PLACER)\b"),
    ("Almacen", r"\b(NATURA)\b"),
]


def strip_acc(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def norm_name(raw):
    s = raw.strip().upper()
    s = s.replace("´", "'").replace("`", "'")
    s = strip_acc(s.replace("Ñ", "\x00")).replace("\x00", "Ñ")  # saca tildes, conserva Ñ
    s = re.sub(r"[\s]+", " ", s)
    s = s.replace(" ,", ",").strip(" .,-")
    for pat, rep in FIX_TOKENS:
        s = re.sub(pat, rep, s)
    for pat, rep in UNITS:
        s = re.sub(pat, rep, s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def is_junk(n):
    if not n or n in JUNK_EXACT:
        return True
    if re.fullmatch(r"[\d.,\s/]+(ML|L|G)?", n):      # precios/numeros sueltos
        return True
    if re.fullmatch(r"\d{8,}", n):                    # codigos de barra como nombre
        return True
    if len(n) <= 3:
        return True
    if re.search(r"\bOFERTA\b|\bX PACK\b", n):        # duplicado comercial del mismo item
        return True
    return False


def category(n):
    for cat, pat in CATEGORIES:
        if re.search(pat, n):
            return cat
    return "Otros"


def sku(n, used):
    base = re.sub(r"[^A-Z0-9]+", "-", strip_acc(n)).strip("-")[:24].strip("-")
    s = base or "PROD"
    i = 2
    while s in used:
        s = f"{base}-{i}"
        i += 1
    used.add(s)
    return s


rows = [r for r in csv.DictReader(open(D + "products_raw.csv")) if r["active"] == "t"]
groups = defaultdict(list)
dropped = []
for r in rows:
    n = norm_name(r["name"])
    if is_junk(n):
        dropped.append((r["id"], r["name"], n))
        continue
    groups[n].append(r["id"])

used = set()
with open(D + "productos_normalizados.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["sku", "name", "category", "unitLabel", "odoo_ids"])
    for n in sorted(groups):
        w.writerow([sku(n, used), n, category(n), "unidad", "|".join(sorted(groups[n], key=int))])

with open(D + "productos_descartados.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["odoo_id", "name_original", "name_normalizado"])
    w.writerows(dropped)

# ---------- clientes ----------

CLI_JUNK = {"TEST", "", "CLIENTE LOCAL", "LOCAL", "PRESUPUESTO", "1039 PARKWAY DRIVE"}

STREET_RE = re.compile(
    r"^(AV\.?\s+)?[\wÑÁÉÍÓÚ\.\s]+?\s+(\d{1,5}|Y\s+[\wÑÁÉÍÓÚ\.\s]+)$")


def norm_cli(raw):
    s = re.sub(r"\s+", " ", raw.strip().upper())
    s = re.sub(r"\s+", " ", s.replace("AV.", "AV ")).replace(" Y/ ", " Y ")
    s = re.sub(r"\bDOREGO\b", "DORREGO", s)
    s = re.sub(r"\bSTGO\b", "SANTIAGO DEL ESTERO", s)
    s = re.sub(r"\b20 SEPTIEMBRE\b", "20 DE SEPTIEMBRE", s)
    s = re.sub(r"\bLIBERTA\b", "LIBERTAD", s)
    s = re.sub(r"\bF\.? DE LA PLAZA\b", "FORTUNATO DE LA PLAZA", s)
    s = re.sub(r"\bF\.?ACOSTA\b", "FELIX U ACOSTA", s)
    s = re.sub(r"\bP\.? JUNTA\b", "PRIMERA JUNTA", s)
    s = re.sub(r"\bM\.? BRAVO\b", "MARIO BRAVO", s)
    s = re.sub(r"\bAV (\d+)\b", r"AVENIDA \1", s)
    return re.sub(r"\s+", " ", s).strip()


def looks_address(s):
    return bool(re.search(r"\d", s)) or " Y " in s


prs = [r for r in csv.DictReader(open(D + "partners_raw.csv"))]
cli = [r for r in prs if r["active"] == "t" and int(r["customer_rank"]) > 0
       and r["type"] in ("contact", "")]

seen, out, cdrop = {}, [], []
for r in cli:
    n = norm_cli(r["name"] or r["street"])
    if n in CLI_JUNK or len(n) < 3:
        cdrop.append((r["id"], r["name"]))
        continue
    addr = norm_cli(r["street"]) if r["street"] else ("" if not looks_address(n) else n)
    name = n
    key = n
    if key in seen:
        prev = seen[key]
        prev["odoo_ids"].append(r["id"])
        if not prev["address"] and addr:
            prev["address"] = addr
        if not prev["phone"] and r["phone"]:
            prev["phone"] = r["phone"]
        continue
    seen[key] = {"name": name, "address": addr, "phone": r["phone"],
                 "city": r["city"] or "Mar del Plata", "cuit": r["vat"],
                 "odoo_ids": [r["id"]]}
    out.append(seen[key])

with open(D + "clientes_normalizados.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["name", "address", "city", "phone", "cuit", "odoo_ids"])
    for c in sorted(out, key=lambda x: x["name"]):
        w.writerow([c["name"], c["address"], c["city"], c["phone"], c["cuit"],
                    "|".join(sorted(c["odoo_ids"], key=int))])

with open(D + "clientes_descartados.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["odoo_id", "name_original"])
    w.writerows(cdrop)

print("productos:", len(groups), "descartados:", len(dropped))
print("clientes:", len(out), "descartados:", len(cdrop))
print("merges producto:", sum(1 for v in groups.values() if len(v) > 1))
