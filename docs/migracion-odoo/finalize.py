"""Asigna un EAN por producto (1 a 1, greedy por score) y arma el CSV final."""
import csv
from collections import Counter, defaultdict

D = "/Volumes/Enclosure/DEV/ERP/docs/migracion-odoo/"

cands = list(csv.DictReader(open(D + "candidatos.csv")))
genericos = {r["sku"] for r in csv.DictReader(open(D + "genericos.csv"))}
prods = list(csv.DictReader(open(D + "productos_normalizados.csv")))

by_prod = defaultdict(list)
for c in cands:
    c["score"] = float(c["score"])
    by_prod[c["sku_actual"]].append(c)

# greedy global: el par (producto, EAN) de mayor score se queda con el EAN,
# y cada uno sale del juego. El resto busca su siguiente candidato libre.
# piso: si el candidato libre es mucho peor que el mejor del producto, no vale
# la pena forzarlo — es preferible dejarlo sin EAN que asignar cualquier cosa
MIN_ABS = 0.45
REL = 0.80
mejor = {sku: max(c["score"] for c in cs) for sku, cs in by_prod.items()}

pairs = sorted(cands, key=lambda c: -c["score"])
tomado_ean, asignado = {}, {}
for c in pairs:
    if c["sku_actual"] in asignado or c["ean"] in tomado_ean:
        continue
    if c["score"] < max(MIN_ABS, REL * mejor[c["sku_actual"]]):
        continue
    asignado[c["sku_actual"]] = c
    tomado_ean[c["ean"]] = c["sku_actual"]

out = []
for p in prods:
    if p["sku"] in genericos:
        out.append({"sku_actual": p["sku"], "name": p["name"], "category": p["category"],
                    "ean_sepa": "", "descripcion_sepa": "", "marca_sepa": "", "score": "",
                    "confianza": "generico", "medida_coincide": "",
                    "nota": "nombre agrupador (se cargaba sin SKU en Odoo): cubre varios "
                            "productos reales — desglosar antes de asignar EAN",
                    "alternativas": ""})
        continue
    a = asignado.get(p["sku"])
    if not a:
        top = by_prod[p["sku"]][0] if by_prod.get(p["sku"]) else None
        conf, nota = "sin match", ""
        if top:
            duenio = tomado_ean.get(top["ean"])
            if duenio and duenio != p["sku"]:
                otro = asignado[duenio]
                # mismo EAN pretendido por dos productos mios: o son el mismo
                # articulo cargado dos veces, o uno de los dos matcheo mal
                conf = "duplicado"
                nota = (f"su mejor EAN ({top['ean']} {top['descripcion'][:40]}) "
                        f"quedo para '{otro['name']}' ({otro['score']:.2f} vs "
                        f"{top['score']:.2f}) — ver si son el mismo producto")
            else:
                nota = (f"sin candidato libre suficientemente bueno; el mejor era "
                        f"{top['ean']} {top['descripcion'][:40]} ({top['score']:.2f})")
        out.append({"sku_actual": p["sku"], "name": p["name"], "category": p["category"],
                    "ean_sepa": "", "descripcion_sepa": "", "marca_sepa": "", "score": "",
                    "confianza": conf, "medida_coincide": "", "nota": nota,
                    "alternativas": ""})
        continue
    s = a["score"]
    conf = "alta" if s >= 0.62 else ("media" if s >= 0.45 else "baja")
    # que perdio contra el elegido: sirve para auditar
    alt = " || ".join(f"{c['ean']} {c['descripcion'][:45]} ({c['score']:.2f})"
                      for c in by_prod[p["sku"]][:4] if c["ean"] != a["ean"])
    out.append({"sku_actual": p["sku"], "name": p["name"], "category": p["category"],
                "ean_sepa": a["ean"], "descripcion_sepa": a["descripcion"],
                "marca_sepa": a["marca"], "score": f"{s:.2f}", "confianza": conf,
                "medida_coincide": a["medida_coincide"],
                "nota": "" if a["rank"] == "1" else f"tomo su candidato #{a['rank']} "
                        "(los mejores ya estaban asignados a otro producto)",
                "alternativas": alt})

cols = ["sku_actual", "name", "category", "ean_sepa", "descripcion_sepa", "marca_sepa",
        "score", "confianza", "medida_coincide", "nota", "alternativas"]
with open(D + "productos_con_ean.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=cols)
    w.writeheader()
    w.writerows(out)

eans = [r["ean_sepa"] for r in out if r["ean_sepa"]]
assert len(eans) == len(set(eans)), "EAN repetido: la asignacion 1-a-1 fallo"
print(Counter(r["confianza"] for r in out).most_common())
print("EANs asignados:", len(eans), "| unicos:", len(set(eans)))

# reporte aparte: los que se pelearon el mismo EAN.
# Si los dos nombres se parecen mucho, es el mismo articulo cargado dos veces;
# si no, uno de los dos matcheo mal contra una descripcion generica del super.
import re as _re


def _toks(n):
    return set(_re.sub(r"[^A-Z0-9Ñ ]", " ", n.upper()).split())


dups = []
for r in out:
    if r["confianza"] != "duplicado":
        continue
    m = _re.search(r"quedo para '(.*?)'", r["nota"])
    otro = m.group(1) if m else ""
    a, b = _toks(r["name"]), _toks(otro)
    j = len(a & b) / len(a | b) if a | b else 0
    dif = a ^ b
    # difieren en medida o en variedad -> son productos distintos, no un duplicado
    distinto = any(_re.fullmatch(r"\d+(?:\.\d+)?(?:ML|L|G|KG)", t) for t in dif) or \
        bool(dif & {"NEGRA", "ROJA", "RUBIA", "BLANCA", "BLANCO", "TINTO", "IPA",
                    "ZERO", "CERO", "LIGHT", "FREE", "DULCE", "BRUT", "RED", "BLACK",
                    "LATA", "PETACA", "MALBEC", "CABERNET", "CHARDONNAY",
                    "MANZANA", "NARANJA", "POMELO", "DURAZNO", "LIMON", "CITRIC",
                    "CITRUS", "UVA", "PERA", "AZUL", "TAMARINDO", "RASPBERRY",
                    "CHOCOLATE", "CAFE", "MANGO", "COSMIC", "SABORES", "SABORIZADOS",
                    "SURTIDO", "SURTIDOS", "CREAM", "DORADA", "ICE", "COLA", "AGUA",
                    "S/ALCOHOL", "MIXFRUTAL", "MULTIFRUTA"})
    r = dict(r, tipo=("posible duplicado real" if j >= 0.5 and not distinto
                      else "match dudoso"),
             compite_con=otro)
    dups.append(r)
cols_d = cols + ["tipo", "compite_con"]
with open(D + "duplicados_a_revisar.csv", "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=cols_d)
    w.writeheader()
    w.writerows(dups)
print("duplicados a revisar:", len(dups),
      "|", Counter(d["tipo"] for d in dups).most_common())
