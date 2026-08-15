#!/usr/bin/env node
/**
 * Load SED-E DE BEBIDAS wholesale list into ProductPrice (tier Mayorista).
 *
 *   node scripts/load-lista-mayorista.mjs           # dry-run
 *   node scripts/load-lista-mayorista.mjs --write   # upsert Mayorista
 *
 * Needs DATABASE_URL (injected by factory/pg_migrate.py).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";

const ROOT = dirname(fileURLToPath(import.meta.url));
const WRITE = process.argv.includes("--write");
const LIST_PATH = join(ROOT, "lista-mayorista-2026-08-14.txt");

const STOP = new Set([
  "DE", "DEL", "LA", "EL", "LOS", "LAS", "Y", "EN", "X", "AL", "CON",
]);

const ALIAS = [
  [/^BEEFETER\b/, "BEEFEATER"],
  [/^JOHNNIE RED\b/, "RED LABEL"],
  [/^JOHNNIE DOBLE BLACK\b/, "DOUBLE BLACK"],
  [/^JOHNNIE BLACK\b/, "BLACK LABEL"],
  [/^JOHNNIE GOLD\b/, "GOLD LABEL"],
  [/^JOHNNIE GREEN\b/, "GREEN LABEL"],
  [/^JOHNNIE BLUE\b/, "BLUE LABEL"],
  [/^JB WHISKY\b/, "J Y B"],
  [/^JACK DANIEL\b/, "JACK DANIELS"],
  [/^SHERIDANS\b/, "SHERIDANS"],
  [/^MALIBU\b/, "MALIBU"],
  [/^TRES PLUMAS CAFE AL CONAC\b/, "CAFE AL CONAC"],
  [/^DOCTOR LEMON\b/, "DR LEMON"],
  [/^FRIZZE\b/, "FRIZZE"],
  [/^SEVEN UP\b/, "7 UP"],
  [/^GINEBRA LLAVE\b/, "GINEBRA LLAVE"],
  [/^HAVANA CLUB\b/, "HAVANA CLUB DORADO"],
  [/^BACARDI\b/, "RON BACARDI"],
  [/^PETACA DOBLE V\b/, "DOBLE V PETACA"],
  [/^PETACA GLOUCESTER\b/, "GLOUCESTER WHISKY PETACA"],
  [/^NEW STYLE VODKA PETACA\b/, "NEW STYLE PETACA VODKA"],
  [/^BLENDERS WHISKY PETACA\b/, "BLENDERS WHISKY PETACA"],
  [/^MOUNTIER\b/, "MONTIER"],
  [/^NAVARRO CORREA ESPUMANTE\b/, "NAVARRO CORREA EXTRA BRUT"],
  [/^NAVARRO CORREA VINO\b/, "NAVARRO CORREA MALBEC"],
  [/^DADA 7\b/, "DADA"],
  [/^FEDERICO DE ALVEAR\b/, "FEDERICO DE ALVEAR"],
  [/^SEXIFISH\b/, "SEXIFISH"],
  [/^MUNECO REBELDE\b/, "MUNECO REBELDE"],
  [/^VALENTIN LACRADO\b/, "DON VALENTIN LACRADO"],
  [/^SAN FELICIEN\b/, "SAINT FELICIEN"],
  [/^LAS MORAS\b/, "FINCA LAS MORAS"],
  [/^ESCORIHUELA\b/, "ESCORIHUELA"],
  [/^PASO TOROS\b/, "PASO DE LOS TOROS"],
  [/^AGUA VILLAMANAOS\b/, "VILLA MANAOS"],
  [/^SODA VILLAMANAOS\b/, "SODA MANAOS"],
  [/^BIDON MANAOS\b/, "BIDONES VILLA MANAOS"],
  [/^BIDON VILLA DEL SUR\b/, "BIDONES VILLA DEL SUR"],
  [/^VILLAVICENCIO 500 SG\b/, "VILLAVICENCIO 500ML"],
  [/^CUNNINGTON\b/, "CUNNINGTON"],
  [/^PURE TOMATE DE LA HUERTA\b/, "LA HUERTA PULPA"],
  [/^SACHET MAYONESA MENOYO\b/, "MAYONESA MENOYO"],
  [/^ROLLO COCINA SUSSEX\b/, "ROLLO COCINA SUSEX"],
  [/^HIGIENICO HIGIENOL FRESH\b/, "PAPEL HIGIENICO HIGIENOL FRESH"],
  [/^HIGIENICO HIGIENOL DH PLUS\b/, "PAPEL HIGIENICO HIGIENOL DH PLUS"],
  [/^HIGIENICO HIGIENOL 80M\b/, "PAPEL HIGIENICO HIGIENOL MAX"],
  [/^ACEITE GIRASOL CAMPECHANA 900\b/, "ACEITE LA CAMPECHANA GIRASOL"],
  [/^AZUCAR CAMPECHANA\b/, "AZUCAR LA CAMPECHANA"],
  [/^CANCILLER BOTELLON TINTO\b/, "CANCILLER TINTO"],
  [/^CANCILLER BOTELLON BLANCO DULCE\b/, "CANCILLER BLANCO DULCE"],
  [/^1882 LATA\b/, "FERNET 1882 LATA"],
  [/^1882 750\b/, "FERNET 1882 750"],
  [/^BRANCA MINI\b/, "FERNET BRANCA MINI"],
  [/^BRANCA 450\b/, "BRANCA 450"],
  [/^BRANCA 750\b/, "BRANCA 750"],
  [/^BRANCA 1L\b/, "FERNET BRANCA 1L"],
  [/^GIN ACONCAGUA\b/, "GIN ACONCAGUA"],
  [/^GORDONS LATA\b/, "GIN GORDONS LATA"],
  [/^GORDONS PINK\b/, "GIN GORDONS PINK"],
  [/^GORDONS$/, "GIN GORDONS 700ML"],
  [/^GORDONS\b/, "GIN GORDONS"],
  [/^BURNETTS\b/, "GIN BURNETTS"],
  [/^JAGGER\b/, "GIN JAGGER"],
  [/^MERLE\b/, "GIN MERLE"],
  [/^BRIGHTON\b/, "GIN BRIGHTON"],
  [/^BLENDERS 1L\b/, "BLENDERS 1L"],
  [/^OLD SMUGGLER 750\b/, "OLD SMUGGLER 750"],
  [/^GLOUCESTER 1L\b/, "GLOUCESTER"],
  [/^GLOUCESTER 1 L\b/, "GLOUCESTER"],
  [/^JOHNNIE DOBLE BLACK\b/, "DOUBLE BLACK"],
  [/^361 1L\b/, "361 LATA"],
  [/^361 1 L\b/, "361 LATA"],
  [/^LA FELIZ\b/, "LA FELIZ"],
  [/^BRISTOL LAGER\b/, "BRISTOL LAGER"],
  [/^GORDONS$/, "GIN GORDONS 700ML"],
  [/^HAVANA CLUB\b/, "HAVANA CLUB DORADO"],
  [/^BACARDI\b/, "RON BACARDI"],
  [/^KROWN$/, "KROWN VODKA PETACA"],
  [/^SMIRNOFF COMUN\b/, "SMIRNOFF CLASICO"],
  [/^SKYY COMUN\b/, "SKYY COMUN"],
  [/^SERNOVA CLASICO\b/, "SERNOVA VODKA"],
  [/^TERMAS\b/, "TERMA"],
  [/^WIERQUER\b/, "WIERQUER"],
  [/^KILSEN\b/, "KILSEN"],
  [/^361 1L\b/, "361"],
  [/^IMPERIAL LAGER 710\b/, "IMPERIAL RUBIA 710"],
  [/^ANDES 710\b/, "ANDES 710"],
  [/^STELLA RUBIA 473\b/, "STELLA RUBIA 473"],
  [/^QUILMES RUBIA 473\b/, "QUILMES 473"],
  [/^PATAGONIA AMBER 710\b/, "PATAGONIA AMBER LAGER 710"],
  [/^MANAOS AGUA 600\b/, "MANAOS AGUA 500"],
  [/^MANAOS 3L\b/, "MANAOS COLA 3L"],
  [/^COCA 354\b/, "COCA 354"],
  [/^COCA 1.5\b/, "COCA 1.5L"],
  [/^COCA 2.25\b/, "COCA 2.25L"],
  [/^COCA 2.5\b/, "COCA 2.5"],
  [/^COCA 500\b/, "COCA 500ML"],
  [/^H2O 1.5\b/, "H2O"],
  [/^LEVITE 1.5\b/, "LEVITE"],
  [/^BRIO 1.5\b/, "BRIO"],
  [/^CEPITA 1L\b/, "CEPITA 1L"],
  [/^BAGGIO 1L\b/, "BAGGIO"],
  [/^BAGGIO 200\b/, "BAGGIO"],
  [/^GLACIAR 1.5\b/, "GLACIAR 1.5L"],
  [/^VILLA DEL SUR 1.5\b/, "VILLA DEL SUR 1.5L"],
  [/^VILLA DEL SUR 600\b/, "VILLA DEL SUR 600ML"],
  [/^VILLAVICENCIO 1.5\b/, "VILLAVICENCIO 1.5L"],
  [/^PEPSI 1.5\b/, "PEPSI 1.5L"],
  [/^PEPSI BLACK 1.5\b/, "PEPSI BLACK 1.5L"],
  [/^PEPSI 2L\b/, "PEPSI 2L"],
  [/^PEPSI 500\b/, "PEPSI 500ML"],
  [/^MIRINDA 500\b/, "MIRINDA 500ML"],
  [/^7 UP 500\b/, "7 UP 500ML"],
  [/^7 UP 1.5\b/, "7 UP 1.5L"],
  [/^7 UP FREE 1.5\b/, "7 UP FREE 1.5L"],
  [/^7 UP 2L\b/, "7 UP 2L"],
  [/^7 UP 2.25\b/, "7 UP 2.25L"],
  [/^SPEED 250\b/, "SPEED 250"],
  [/^SPEED 500\b/, "SPEED 500"],
  [/^MONSTER 500\b/, "MONSTER"],
  [/^GATORADE 500\b/, "GATORADE 500"],
  [/^GATORADE 1.25\b/, "GATORADE 1.25"],
  [/^AQUARIUS POMELO 1.5\b/, "AQUARIUS POMELO 1.5"],
  [/^AQUARIUS PERA 1.5\b/, "AQUARIUS PERA 1.5"],
  [/^AQUARIUS UVA 1.5\b/, "AQUARIUS UVA 1.5"],
  [/^PASO DE LOS TOROS POMELO 1.5\b/, "PASO DE LOS TOROS POMELO 1.5"],
  [/^PASO DE LOS TOROS TONICA 1.5\b/, "PASO DE LOS TOROS TONICA 1.5"],
  [/^PASO DE LOS TOROS POMELO 500\b/, "PASO DE LOS TOROS POMELO 500"],
  [/^PASO DE LOS TOROS TONICA 500\b/, "PASO DE LOS TOROS TONICA 500"],
  [/^PAPAS PEHUAMAR\b/, "PAPA PEHUAMAR"],
  [/^MAICITOS PEHUAMAR\b/, "MAICITOS PEHUAMAR"],
  [/^DILEMA MALBEC\b/, "DILEMA TINTO"],
  [/^ESTANCIA BLANCO DULCE\b/, "ESTANCIA MENDOZA BLANCO DULCE"],
  [/^ESTANCIA TINTO\b/, "ESTANCIA MENDOZA MALBEC"],
  [/^ALMA MORA\b/, "ALMA MORA"],
  [/^AIME\b/, "AIME"],
  [/^ALARIS\b/, "ALARIS"],
  [/^BAUTISMO\b/, "BAUTISMO"],
  [/^CHACABUCO TINTO\b/, "CHACABUCO"],
  [/^COLON\b/, "COLON"],
  [/^DADA\b/, "DADA"],
  [/^EMILIA\b/, "EMILIA"],
  [/^LOLA\b/, "LOLA"],
  [/^SUTER\b/, "SUTER"],
  [/^TALISMAN\b/, "TALISMAN"],
  [/^QUARA VARIETAL\b/, "QUARA"],
  [/^PORTILLO TINTO\b/, "PORTILLO MALBEC"],
  [/^SANTA JULIA TINTO MALBEC\b/, "SANTA JULIA MALBEC"],
  [/^TRAPICHE COSECHA\b/, "TRAPICHE MALBEC"],
  [/^TRAPICHE RESERVA\b/, "TRAPICHE RESERVA"],
  [/^VASCO VIEJO\b/, "VASCO VIEJO TINTO"],
  [/^CONCILIO TINTO\b/, "CONCILIO TINTO"],
  [/^TERMIDOR\b/, "TERMIDOR TINTO"],
  [/^ZUMUVA\b/, "ZUMUVA TINTO"],
  [/^CUSENIER\b/, "CUSENIER"],
  [/^TRES PLUMAS HUEVO\b/, "LICOR HUEVO TRES PLUMAS"],
  [/^TRES PLUMAS CACAO\b/, "TRES PLUMAS CACAO"],
  [/^TRES PLUMAS DULCE DE LECHE\b/, "LICOR DULCE DE LECHE"],
  [/^TRES PLUMAS CHOCOLATE BLANCO\b/, "LICOR CHOCOLATE"],
  [/^CINZANO\b/, "CINZANO ROSSO"],
  [/^GANCIA S\/ALCOHOL LATA\b/, "GANCIA S/ALCOHOL LATA"],
  [/^DOCTOR LEMON LATA\b/, "DR LEMON LATA"],
  [/^DOCTOR LEMON VODKA 1L\b/, "DR LEMON VODKA 1L"],
  [/^DOCTOR LEMON LIMON 1L\b/, "DR LEMON LIMON 1L"],
  [/^FRIZZE 1L\b/, "FRIZZE AZUL 1L"],
  [/^KROWN$/, "KROWN VODKA PETACA"],
  [/^BUHERO 750\b/, "BUHERO"],
  [/^SMIRNOFF LATA\b/, "SMIRNOFF LATA"],
  [/^GORDONS LATA\b/, "GIN GORDONS LATA"],
  [/^NEW STYLE SABORES\b/, "NEW STYLE"],
  [/^PLATO VOLADOR SABORES\b/, "PLATO VOLADOR"],
  [/^ABSOLUT SABORES\b/, "ABSOLUT"],
  [/^SERNOVA SABORES\b/, "SERNOVA"],
  [/^SKYY SABORES\b/, "SKYY"],
  [/^SMIRNOFF SABORES\b/, "SMIRNOFF"],
];

function fold(s) {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ñ/gi, "n")
    .toUpperCase()
    .replace(/['’]/g, "")
    .replace(/(\d)\.(\d)/g, "$1DEC$2")
    .replace(/(\d)([A-Z])/g, "$1 $2")
    .replace(/([A-Z])(\d)/g, "$1 $2")
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/DEC/g, ".")
    .replace(/\b(ML|CC|CM3)\b/g, "")
    .replace(/\bLITROS?\b/g, "L")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s) {
  return fold(s).split(" ").filter((t) => t && !STOP.has(t));
}

function aliasName(name) {
  const n = fold(name);
  for (const [re, to] of ALIAS) {
    if (re.test(n)) return fold(n.replace(re, to));
  }
  return n;
}

function parseList(text) {
  const items = [];
  let section = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1);
      continue;
    }
    const parts = line.split("\t");
    const name = parts[0].trim();
    const priceRaw = (parts[1] || "").trim();
    const meta = Object.fromEntries(
      parts.slice(2).map((p) => {
        const i = p.indexOf("=");
        return i < 0 ? [p, true] : [p.slice(0, i), p.slice(i + 1)];
      }),
    );
    if (priceRaw === "skip" || meta.razon) {
      items.push({
        section,
        name,
        skip: true,
        reason: meta.razon || "skip",
        group: meta.group || null,
      });
      continue;
    }
    const price = Number(priceRaw);
    if (!Number.isFinite(price) || price <= 0) {
      items.push({ section, name, skip: true, reason: "precio invalido" });
      continue;
    }
    items.push({
      section,
      name,
      price,
      pack: meta.pack ? Number(meta.pack) : 1,
      lista: meta.lista ? Number(meta.lista) : price,
      group: meta.group || null,
      skip: false,
    });
  }
  return items;
}

function isComunLike(name) {
  return /\b(COMUN|CLASICO|CLASSICO|REGULAR|PETACA|LATA)\b/.test(fold(name));
}

function sizeTokens(name) {
  const f = fold(name);
  const out = [];
  const m = f.match(/\b(\d+(?:\s*[.,]\s*\d+)?)\s*(L|ML|G|KG|M)?\b/g);
  if (m) out.push(...m.map((x) => x.replace(/\s+/g, "")));
  if (/\b750\b/.test(f)) out.push("750");
  if (/\b700\b/.test(f)) out.push("700");
  if (/\b473\b/.test(f)) out.push("473");
  if (/\b710\b/.test(f)) out.push("710");
  if (/\b1L\b/.test(f) || /\b1 L\b/.test(f)) out.push("1L");
  return out;
}

function normSize(s) {
  return fold(s).replace(/ML/g, "").replace(/ /g, "");
}

function sizeOverlap(a, b) {
  const as = sizeTokens(a).map(normSize);
  const bs = sizeTokens(b).map(normSize);
  if (!as.length || !bs.length) return 0;
  return as.some((x) => bs.includes(x)) ? 1 : -1;
}

function score(query, product) {
  const q = aliasName(query);
  const p = fold(product);
  if (q === p) return 100;
  if (/\b(ZERO|FREE|LIGHT|CERO)\b/.test(p) && !/\b(ZERO|FREE|LIGHT|CERO)\b/.test(q)) {
    /* keep going to token score with penalty */
  } else if (p.startsWith(q + " ") || p.startsWith(q) || q.startsWith(p + " ")) {
    const so = sizeOverlap(q, p);
    if (so < 0) return 60;
    return so > 0 || p === q || p.startsWith(q + " ") ? 90 : 82;
  }
  const qt = tokens(q);
  const pt = tokens(p);
  if (!qt.length) return 0;
  const hit = qt.filter((t) => pt.includes(t)).length;
  const extra = pt.filter((t) => !qt.includes(t) && !/^\d/.test(t)).length;
  let s = (hit / qt.length) * 74 - extra * 3;
  const so = sizeOverlap(q, p);
  if (so > 0) s += 14;
  else if (so < 0) s -= 18;
  if (/\b(ZERO|FREE|LIGHT|CERO)\b/.test(p) && !/\b(ZERO|FREE|LIGHT|CERO)\b/.test(q)) s -= 20;
  if (/\bPETACA\b/.test(p) && !/\bPETACA\b/.test(q)) s -= 25;
  return s;
}

function pickBySize(query, scored) {
  const sized = scored.filter((x) => sizeOverlap(aliasName(query), x.p.name) > 0);
  if (sized.length === 1) return sized;
  if (sized.length > 1) return sized;
  return scored;
}

const FAMILY_SECTIONS = new Set([
  "VINOS",
  "VINOS_CAJA",
  "ESPUMANTE",
  "JUGOS_GASEOSAS_AGUAS",
  "ENERGIZANTES",
  "APERITIVOS",
  "LICORES",
  "RON",
  "PETACAS",
]);

const FORCE = {
  "LA FELIZ 1L": ["LA FELIZ"],
  "BRISTOL LAGER 473": ["BRISTOL LAGER"],
  "JOHNNIE DOBLE BLACK 750": ["DOUBLE BLACK"],
  "GLOUCESTER 1L": ["GLOUCESTER"],
};

function matchItem(item, products) {
  const forced = FORCE[item.name];
  if (forced) {
    const hits = products.filter((p) => forced.includes(p.name));
    if (hits.length) return { kind: "exact", products: hits };
  }
  const q = item.name;

  if (item.group === "sabores") {
    const brand = aliasName(q).replace(/\bSABORES\b/, "").trim();
    const hits = products.filter((p) => {
      const n = fold(p.name);
      if (!n.startsWith(brand)) return false;
      if (n === brand) return false;
      if (/\b(COMUN|CLASICO|PETACA|LATA|ICE)\b/.test(n) && !/SABOR/.test(n)) return false;
      if (/\b473\b/.test(n) && brand === "SMIRNOFF") return false;
      if (/\bPETACA\b/.test(n)) return false;
      if (/\bVODKA\b/.test(n) && !/SABOR/.test(n)) return false;
      return true;
    });
    if (hits.length) return { kind: "group", products: hits };
  }

  let scored = products
    .map((p) => ({ p, s: score(q, p.name) }))
    .filter((x) => x.s >= 58)
    .sort((a, b) => b.s - a.s);

  if (!scored.length) return { kind: "missing", products: [] };

  scored = pickBySize(q, scored);
  const top = scored[0].s;
  const best = scored.filter((x) => x.s >= top - 6 && x.s >= 64);

  if (best.length === 1 && best[0].s >= 64) {
    return { kind: best[0].s >= 80 ? "exact" : "weak-ok", products: [best[0].p], scores: [best[0]] };
  }

  if (best.length > 1) {
    const brand = tokens(aliasName(q))[0];
    const sameFamily = brand && best.every((x) => fold(x.p.name).startsWith(brand));
    const sized = best.filter((x) => sizeOverlap(aliasName(q), x.p.name) > 0);
    if (sized.length === 1) {
      return { kind: "exact", products: [sized[0].p], scores: [sized[0]] };
    }
    if (sameFamily && FAMILY_SECTIONS.has(item.section) && !/CAJON/.test(fold(q))) {
      const cleaned = (sized.length ? sized : best)
        .map((x) => x.p)
        .filter((p) => !/\bPETACA\b/.test(fold(p.name)) || /\bPETACA\b/.test(fold(q)));
      if (cleaned.length === 1) return { kind: "exact", products: cleaned };
      if (cleaned.length) return { kind: "family", products: cleaned };
    }
    if (sized.length > 1 && FAMILY_SECTIONS.has(item.section)) {
      return { kind: "family", products: sized.map((x) => x.p) };
    }
    return { kind: "ambiguous", products: best.slice(0, 8).map((x) => x.p), scores: best.slice(0, 8) };
  }

  if (scored[0].s >= 62) {
    return { kind: "weak-ok", products: [scored[0].p], scores: [scored[0]] };
  }
  return { kind: "missing", products: [] };
}

function money(n) {
  return Number(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  ssl: false,
  connect_timeout: 20,
});

const items = parseList(readFileSync(LIST_PATH, "utf8"));
const tiers = await sql`SELECT id, name, "isDefault" FROM "PriceTier" WHERE "isActive" = true`;
const mayorista = tiers.find((t) => t.name === "Mayorista");
if (!mayorista) {
  console.error("No PriceTier Mayorista");
  process.exit(1);
}

const products = await sql`
  SELECT p.id, p.sku, p.name, c.name AS category
  FROM "Product" p
  JOIN "Category" c ON c.id = p."categoryId"
  WHERE p."isActive" = true
  ORDER BY p.name
`;

const skipped = [];
const missing = [];
const ambiguous = [];
const updates = []; // {item, products, kind}

for (const item of items) {
  if (item.skip) {
    skipped.push(item);
    continue;
  }
  const m = matchItem(item, products);
  if (m.kind === "missing") missing.push(item);
  else if (m.kind === "ambiguous") ambiguous.push({ item, match: m });
  else updates.push({ item, match: m });
}

const seen = new Set();
const rows = [];
for (const u of updates) {
  for (const p of u.match.products) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    rows.push({ productId: p.id, name: p.name, sku: p.sku, price: u.item.price, from: u.item.name, kind: u.match.kind });
  }
}

console.log(`lista ${items.length}  skip ${skipped.length}  match-lineas ${updates.length}  sku ${rows.length}`);
console.log(`faltan ${missing.length}  ambiguos ${ambiguous.length}`);
console.log(`modo ${WRITE ? "WRITE Mayorista" : "DRY-RUN"}`);

console.log("\n=== MUESTRA MATCH (hasta 25) ===");
for (const u of updates.slice(0, 25)) {
  const names = u.match.products.map((p) => p.name).join(" | ");
  console.log(`- ${u.item.name} $${money(u.item.price)} → ${names} (${u.match.kind})`);
}

if (missing.length) {
  console.log("\n=== FALTAN EN ERP ===");
  for (const it of missing) console.log(`- [${it.section}] ${it.name}  $${money(it.price)}`);
}

if (ambiguous.length) {
  console.log("\n=== AMBIGUOS (no cargados) ===");
  for (const a of ambiguous) {
    const names = a.match.products.map((p) => p.name).join(" | ");
    console.log(`- ${a.item.name} → ${names}`);
  }
}

if (skipped.length) {
  console.log("\n=== SKIP ===");
  for (const s of skipped) console.log(`- ${s.name} (${s.reason})`);
}

if (WRITE && rows.length) {
  let n = 0;
  await sql.begin(async (tx) => {
    for (const r of rows) {
      await tx`
        INSERT INTO "ProductPrice" (id, "productId", "priceTierId", price, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${r.productId}, ${mayorista.id}, ${r.price}, now(), now())
        ON CONFLICT ("productId", "priceTierId")
        DO UPDATE SET price = EXCLUDED.price, "updatedAt" = now()
      `;
      n += 1;
    }
  });
  console.log(`\n✓ ${n} precios Mayorista upsert`);
} else if (!WRITE) {
  console.log(`\n(dry-run) ${rows.length} SKU recibirían precio Mayorista. Re-ejecutar con --write`);
}

await sql.end();
