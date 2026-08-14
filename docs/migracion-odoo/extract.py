import csv, json, re, sys

DUMP = "/Volumes/Enclosure/DEV/analytics/disdeco.dump (1)/dump.sql"
OUT = "/private/tmp/claude-501/-Volumes-Enclosure-DEV-ERP/d552151c-43f1-40b0-b0c8-66272aacccb3/scratchpad/"

def copy_blocks(tables):
    res = {t: {"cols": None, "rows": []} for t in tables}
    cur = None
    with open(DUMP, encoding="utf-8", errors="replace") as f:
        for line in f:
            if cur:
                if line.startswith("\\."):
                    cur = None
                    continue
                res[cur]["rows"].append(line.rstrip("\n").split("\t"))
                continue
            if line.startswith("COPY public."):
                m = re.match(r"COPY public\.(\w+) \((.*?)\) FROM stdin;", line)
                if m and m.group(1) in res:
                    cur = m.group(1)
                    res[cur]["cols"] = [c.strip() for c in m.group(2).split(",")]
    return res

d = copy_blocks({"product_template", "res_partner", "product_category"})

def dicts(t):
    cols = d[t]["cols"]
    for r in d[t]["rows"]:
        if len(r) != len(cols):
            continue
        yield dict(zip(cols, r))

def jname(v):
    if v in ("\\N", "", None):
        return ""
    try:
        j = json.loads(v.replace("\\\\", "\\"))
        return j.get("es_ES") or j.get("en_US") or ""
    except Exception:
        return v

cats = {r["id"]: jname(r["name"]) for r in dicts("product_category")}

with open(OUT + "products_raw.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["id", "name", "category", "default_code", "active"])
    for r in dicts("product_template"):
        w.writerow([r["id"], jname(r["name"]), cats.get(r["categ_id"], ""),
                    "" if r["default_code"] == "\\N" else r["default_code"], r["active"]])

def nn(v):
    return "" if v in ("\\N", None) else v

with open(OUT + "partners_raw.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["id", "name", "street", "street2", "city", "zip", "phone", "vat",
                "customer_rank", "supplier_rank", "is_company", "active", "type", "parent_id"])
    for r in dicts("res_partner"):
        w.writerow([r["id"], nn(r["name"]), nn(r["street"]), nn(r["street2"]), nn(r["city"]),
                    nn(r["zip"]), nn(r["phone"]), nn(r["vat"]), r["customer_rank"],
                    r["supplier_rank"], r["is_company"], r["active"], nn(r["type"]),
                    nn(r["parent_id"])])

print("products", len(d["product_template"]["rows"]), "partners", len(d["res_partner"]["rows"]))
