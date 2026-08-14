"""Construye catalogo EAN -> descripcion desde los datasets SEPA."""
import csv, glob, os, re, unicodedata
from collections import Counter, defaultdict

OUT = "/private/tmp/claude-501/-Volumes-Enclosure-DEV-ERP/d552151c-43f1-40b0-b0c8-66272aacccb3/scratchpad/"
best = {}   # ean -> [desc, marca, n_sucursales]

for f in sorted(glob.glob("/tmp/sepa/*/productos.csv")):
    if os.path.basename(os.path.dirname(f)) == "s3":
        continue  # duplicado de sepa-3
    with open(f, encoding="utf-8-sig", errors="replace") as fh:
        rd = csv.reader(fh, delimiter="|")
        next(rd, None)
        for r in rd:
            if len(r) < 9:
                continue
            ean, desc, marca = r[3].strip(), r[5].strip(), r[8].strip()
            if not ean.isdigit() or len(ean) < 8 or not desc:
                continue
            e = best.get(ean)
            if e is None:
                best[ean] = [desc, marca, 1]
            else:
                e[2] += 1
                if len(desc) > len(e[0]):      # descripcion mas informativa
                    e[0] = desc
                if not e[1].strip() and marca:
                    e[1] = marca

with open(OUT + "sepa_catalogo.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["ean", "descripcion", "marca", "n_sucursales"])
    for ean, (d, m, n) in sorted(best.items(), key=lambda x: -x[1][2]):
        w.writerow([ean, d, m, n])

print("EANs unicos:", len(best))
