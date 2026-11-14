// Autochequeo del armado de los resumenes diarios. Sin framework, sin base:
//   node scripts/check-day-report.mjs
import assert from 'node:assert/strict';
import { buildDetailedCsv, cell, docNumber, issuedDoc, saleSource, saleTier, sessionSource, sourceLabel, summarizeByDay, summarizeCajas, summarizeClosings, summarizeDay } from '../src/lib/day-report.js';

/** Ventas del 30/08 en hora argentina (los timestamps van naive-UTC, +3h). */
const sales = [
  {
    // 19:04 ART — efectivo, sin comprobante
    orderNumber: 11,
    createdAt: '2026-08-30T22:04:00.000Z',
    total: '1000.00',
    items: [{ quantity: 2, description: null, product: { name: 'Coca 2.25L' } }],
    payments: [{ method: 'CASH', amount: '1000.00', surcharge: '0.00' }],
    invoices: [],
  },
  {
    // 20:30 ART — tarjeta con 10% de recargo, comprobante emitido (simulado)
    orderNumber: 12,
    createdAt: '2026-08-30T23:30:00.000Z',
    total: '2000.00',
    items: [{ quantity: 1, description: 'Hielo 3kg, bolsa', product: { name: 'Hielo' } }],
    payments: [{ method: 'CARD', amount: '2200.00', surcharge: '200.00' }],
    invoices: [
      {
        status: 'ISSUED', type: 'FACTURA_C', puntoDeVenta: 1, numero: 7,
        cae: '9917567', caeVto: '2026-09-09T00:00:00.000Z', importeTotal: '2000.00',
        isMock: true, arcaErrorMsg: null, createdAt: '2026-08-30T23:30:05.000Z',
      },
    ],
  },
  {
    // 22:10 ART del 30 = 01:10 UTC del 31 — QR, la emision fallo
    orderNumber: 13,
    createdAt: '2026-08-31T01:10:00.000Z',
    total: '500.50',
    items: [{ quantity: 3, description: null, product: { name: 'Agua' } }],
    payments: [{ method: 'QR', amount: '500.50', surcharge: '0.00' }],
    invoices: [
      {
        status: 'ERROR', type: 'FACTURA_C', puntoDeVenta: 1, numero: null,
        cae: null, caeVto: null, importeTotal: '500.50', isMock: true,
        arcaErrorMsg: 'timeout WSFEv1', createdAt: '2026-08-31T01:10:03.000Z',
      },
    ],
  },
];

// --- helpers ---
assert.equal(docNumber({ puntoDeVenta: 1, numero: 7 }), '0001-00000007');
assert.equal(docNumber({ puntoDeVenta: 12, numero: null }), '0012-00000000');
assert.equal(issuedDoc(sales[2]), null, 'una Invoice en ERROR no cuenta como emitida');
assert.equal(cell('Hielo 3kg, bolsa'), '"Hielo 3kg, bolsa"', 'la coma tiene que entrecomillar');
assert.equal(cell('dice "hola"'), '"dice ""hola"""', 'la comilla se duplica');
assert.equal(cell('simple'), 'simple');
assert.equal(cell(null), '');

// --- origen: cada caja por su canal, sin sesion de caja es backoffice ---
assert.equal(saleSource({ channel: 'LOCAL', cashSessionId: 's1' }), 'CAJA_1');
assert.equal(saleSource({ channel: 'LOCAL', cashSessionId: 's2', cashSession: { cajaNumber: 2 } }), 'CAJA_2');
assert.equal(saleSource({ channel: 'DISTRIBUIDORA', cashSessionId: 's2' }), 'DISTRIBUIDORA');
assert.equal(saleSource({ channel: 'DISTRIBUIDORA', cashSessionId: null }), 'BO', 'pedido del backoffice');

// --- lista de precios: minorista (default) o mayorista ---
assert.equal(saleTier({ priceTier: { name: 'Local', isDefault: true } }), 'MINORISTA');
assert.equal(saleTier({ priceTier: { name: 'Mayorista', isDefault: false } }), 'MAYORISTA');
assert.equal(saleTier({}), 'MINORISTA');

// --- resumen del dia (ticket) ---
// Cobro en transferencia (distribuidora/BO): suma al total igual que el resto.
const withB2b = [
  ...sales,
  {
    ...sales[0],
    orderNumber: 14,
    priceTier: { name: 'Mayorista', isDefault: false },
    payments: [{ method: 'TRANSFER', amount: '0.10', surcharge: '0.00' }]
  }
];
const day = summarizeDay(withB2b);
assert.equal(day.count, 4);
// 1000 efectivo, 2200 tarjeta (cobrado, con recargo), 500.50 QR, 0.10 transferencia.
assert.deepEqual(day.byMethod, { CASH: 1000, CARD: 2200, QR: 500.5, TRANSFER: 0.1 });
assert.equal(day.surcharge, 200);
assert.equal(day.charged, 3700.6, `sin redondeo a centavos da ${day.charged}`);
// Desglose por lista minorista / mayorista dentro de la caja
assert.equal(day.byTier.minorista.count, 3);
assert.equal(day.byTier.mayorista.count, 1);
assert.equal(day.byTier.mayorista.charged, 0.10);

// --- resumen detallado (solo comprobantes emitidos) ---
const detailed = buildDetailedCsv(sales, '2026-08-30', 'Sede de Bebidas');

assert.ok(detailed.includes('SIMULADOS'), 'debe avisar que los comprobantes son simulados');
assert.ok(detailed.includes('0001-00000007,FACTURA_C,1,7,30/08/2026,20:30,12,9917567,09/09/2026,2000.00,SIMULADO'),
  'fila del comprobante emitida mal armada');
assert.ok(detailed.includes('Comprobantes,1'), 'solo cuenta el emitido');
// El total del detallado es el importe declarado, no lo cobrado con recargo.
assert.ok(detailed.includes('TOTAL,,,,,,,,,2000.00,'), 'el total debe ser el importe del comprobante');
// Las ventas sin comprobante NO aparecen como filas de comprobante.
assert.ok(!detailed.includes('0001-00000000'), 'no debe inventar numero para las no emitidas');
// Pero la fallida se lista aparte con su motivo.
assert.ok(detailed.includes('PENDIENTES'), 'falta la seccion de pendientes');
assert.ok(detailed.includes('13,22:10,500.50,timeout WSFEv1'), 'falta el motivo del fallo');

// Con todo real, el aviso de simulado desaparece.
const realSale = structuredClone(sales[1]);
realSale.invoices[0].isMock = false;
const realDetailed = buildDetailedCsv([realSale], '2026-08-30', 'Sede de Bebidas');
assert.ok(!realDetailed.includes('SIMULADOS'), 'sin mocks no va el aviso');
assert.ok(realDetailed.includes(',REAL'), 'origen REAL');

// Dia sin ventas: no explota y da totales en cero.
assert.deepEqual(summarizeDay([]), {
  count: 0,
  byMethod: {},
  surcharge: 0,
  charged: 0,
  byTier: {
    minorista: { count: 0, byPaymentGroup: { CASH: { count: 0, charged: 0 }, QR_ACCOUNT: { count: 0, charged: 0 } }, byMethod: {}, surcharge: 0, charged: 0 },
    mayorista: { count: 0, byPaymentGroup: { CASH: { count: 0, charged: 0 }, QR_ACCOUNT: { count: 0, charged: 0 } }, byMethod: {}, surcharge: 0, charged: 0 }
  }
});
assert.ok(buildDetailedCsv([], '2026-08-30', 'Sede de Bebidas').includes('Comprobantes,0'));

// --- resumen por cajas ---
assert.equal(sessionSource({ channel: 'LOCAL', cajaNumber: 1 }), 'CAJA_1');
assert.equal(sessionSource({ channel: 'DISTRIBUIDORA' }), 'DISTRIBUIDORA');
assert.equal(sourceLabel('CAJA_1'), 'Caja 1 (Local)');
assert.equal(sourceLabel('DISTRIBUIDORA'), 'Caja Distribuidora / Mayorista');

const multiCajaSales = [
  {
    orderNumber: 101,
    channel: 'LOCAL',
    cashSessionId: 'sess-1',
    cashSession: { cajaNumber: 1 },
    total: 1500,
    priceTier: { name: 'Minorista', isDefault: true },
    items: [
      { quantity: 2, subtotal: 1000, unitPrice: 500, unitCost: 300, product: { id: 'p1', name: 'Fernet', sku: 'FER' } },
      { quantity: 1, subtotal: 500, unitPrice: 500, unitCost: 350, product: { id: 'p2', name: 'Coca', sku: 'COC' } },
    ],
    payments: [{ method: 'CASH', amount: 1500, surcharge: 0 }],
  },
  {
    orderNumber: 102,
    channel: 'LOCAL',
    cashSessionId: 'sess-2',
    cashSession: { cajaNumber: 2 },
    total: 3000,
    priceTier: { name: 'Minorista', isDefault: true },
    items: [
      { quantity: 3, subtotal: 3000, unitPrice: 1000, unitCost: 700, product: { id: 'p3', name: 'Gin', sku: 'GIN' } },
    ],
    payments: [{ method: 'QR', amount: 3000, surcharge: 0 }],
  },
  {
    orderNumber: 103,
    channel: 'DISTRIBUIDORA',
    cashSessionId: 'sess-3',
    cashSession: { channel: 'DISTRIBUIDORA' },
    total: 10000,
    priceTier: { name: 'Mayorista', isDefault: false },
    items: [
      { quantity: 10, subtotal: 10000, unitPrice: 1000, unitCost: 800, product: { id: 'p4', name: 'Cerveza Pack', sku: 'CER' } },
    ],
    payments: [
      { method: 'TRANSFER', amount: 6000, surcharge: 0 },
      { method: 'ACCOUNT', amount: 4000, surcharge: 0 },
    ],
  },
];

const sessions = [
  {
    channel: 'LOCAL',
    cajaNumber: 1,
    status: 'CLOSED',
    openingCash: 500,
    closingCash: 2000,
    user: { name: 'Maxi' },
    movements: [],
  },
];

const cajasReport = summarizeCajas(multiCajaSales, sessions);
assert.equal(cajasReport.cajas.length, 3);
assert.equal(cajasReport.cajas[0].key, 'CAJA_1');
assert.equal(cajasReport.cajas[0].totalRevenue, 1500);
assert.equal(cajasReport.cajas[0].grossProfit, 550); // 1500 - (2*300 + 1*350 = 950) = 550
assert.equal(cajasReport.cajas[0].products.length, 2);
assert.equal(cajasReport.cajas[0].products[0].name, 'Fernet');
assert.equal(cajasReport.cajas[0].session.status, 'CLOSED');
assert.equal(cajasReport.cajas[0].session.expectedCash, 2000); // 500 apertura + 1500 efectivo
assert.equal(cajasReport.cajas[0].session.difference, 0); // 2000 - 2000 = 0

// Caja 2
assert.equal(cajasReport.cajas[1].key, 'CAJA_2');
assert.equal(cajasReport.cajas[1].byMethod.QR.total, 3000);

// Distribuidora
assert.equal(cajasReport.cajas[2].key, 'DISTRIBUIDORA');
assert.equal(cajasReport.cajas[2].mayorista.total, 10000);
assert.equal(cajasReport.cajas[2].creditTotal, 4000); // Cuenta corriente
assert.equal(cajasReport.cajas[2].cashInTotal, 6000); // Transferencia

// Totales generales
assert.equal(cajasReport.totalRevenue, 14500);
assert.equal(cajasReport.salesCount, 3);
assert.equal(cajasReport.totalCredit, 4000);
assert.equal(cajasReport.totalCashIn, 10500);

// Detalle por dia: 01:10 UTC del 31 sigue siendo el 30 en Argentina.
const pay = (amount) => [{ method: 'CASH', amount, surcharge: '0' }];
assert.deepEqual(
  summarizeByDay([
    { createdAt: '2026-08-31T01:10:00.000Z', payments: pay('500.50') },
    { createdAt: '2026-08-30T22:04:00.000Z', payments: pay('1000') },
    { createdAt: '2026-08-31T15:00:00.000Z', payments: pay('200') },
  ]),
  [
    { date: '2026-08-30', count: 2, charged: 1500.5 },
    { date: '2026-08-31', count: 1, charged: 200 },
  ]
);

// Cierres: esperado = apertura + efectivo - retiros activos; faltante y sobrante por separado.
const closings = summarizeClosings(
  [
    { id: 'b', status: 'CLOSED', openingCash: '1000', closingCash: '2500', closedAt: '2026-10-16T02:00:00.000Z',
      user: { username: 'ana' }, movements: [{ amount: '300', status: 'ACTIVE' }, { amount: '999', status: 'CANCELLED' }] },
    { id: 'a', status: 'CLOSED', openingCash: '0', closingCash: '600', closedAt: '2026-10-15T02:00:00.000Z', movements: [] },
    { id: 'c', status: 'OPEN', openingCash: '500', closingCash: null, closedAt: null, movements: [] },
  ],
  { a: 500, b: 2000 }
);
assert.deepEqual(closings.rows.map((r) => [r.expected, r.counted, r.diff]), [[500, 600, 100], [2700, 2500, -200], [500, null, null]]);
assert.deepEqual(closings.short, { count: 1, total: 200 });
assert.deepEqual(closings.over, { count: 1, total: 100 });

console.log('ok — resumen del dia y resumen detallado');

// Tipo y forma de pago: cada venta pertenece a un único grupo, sin duplicar mixtas.
const payment = (method, amount, surcharge = 0) => ({ method, amount, surcharge });
const sale = (wholesale, payments) => ({
  ...sales[0], priceTier: { name: wholesale ? 'Mayorista' : 'Público', isDefault: !wholesale }, payments
});
const grouped = summarizeDay([
  sale(false, [payment('CASH', 100)]),
  sale(false, [payment('CASH', 200), payment('CARD', 330, 30)]),
  sale(false, [payment('QR', 50), payment('ACCOUNT', 75)]),
  sale(false, [payment('CARD', 110, 10)]),
  sale(false, [payment('TRANSFER', 40)]),
  sale(false, [payment('CASH', 0), payment('QR', 30)]),
  sale(true, [payment('CASH', 0.1), payment('CASH', 0.2)]),
  sale(true, [payment('ACCOUNT', 1000)]),
  sale(true, [payment('QR', 800)]),
  sale(true, [payment('CASH', 100), payment('QR', 200)]),
]);
assert.deepEqual(grouped.byTier.minorista.byPaymentGroup, {
  CASH: { count: 1, charged: 100 }, QR_ACCOUNT: { count: 2, charged: 155 },
  MIXED: { count: 1, charged: 530 }, CARD: { count: 1, charged: 110 }, TRANSFER: { count: 1, charged: 40 }
});
assert.deepEqual(grouped.byTier.mayorista.byPaymentGroup, {
  CASH: { count: 1, charged: 0.3 }, QR_ACCOUNT: { count: 2, charged: 1800 }, MIXED: { count: 1, charged: 300 }
});
for (const tier of Object.values(grouped.byTier)) {
  assert.equal(Object.values(tier.byPaymentGroup).reduce((n, group) => n + group.count, 0), tier.count);
  assert.equal(Math.round(Object.values(tier.byPaymentGroup).reduce((n, group) => n + group.charged, 0) * 100), Math.round(tier.charged * 100));
}
assert.equal(grouped.count, 10);
assert.equal(grouped.charged, 3035.3);
assert.equal(grouped.byMethod.CASH, 400.3, 'el detalle de efectivo incluye la porción de las mixtas');
assert.equal(grouped.surcharge, 40, 'los recargos se conservan');
assert.deepEqual(summarizeDay([sale(false, [])]).byTier.minorista.byPaymentGroup.UNSPECIFIED, { count: 1, charged: 0 });
assert.deepEqual(summarizeDay([sale(false, [payment('CASH', 0)])]).byTier.minorista.byPaymentGroup.CASH, { count: 1, charged: 0 });

// Ejemplo solicitado: 15 efectivo + 4 QR/cuenta público; mayorista 4 ventas.
const requested = summarizeDay([
  ...Array.from({ length: 15 }, () => sale(false, [payment('CASH', 7000)])),
  ...Array.from({ length: 4 }, () => sale(false, [payment('QR', 10000)])),
  ...Array.from({ length: 4 }, () => sale(true, [payment('CASH', 34500)])),
]);
assert.equal(requested.byTier.minorista.count, 19);
assert.equal(requested.byTier.minorista.charged, 145000);
assert.equal(requested.byTier.minorista.byPaymentGroup.CASH.count, 15);
assert.equal(requested.byTier.minorista.byPaymentGroup.QR_ACCOUNT.count, 4);
assert.equal(requested.byTier.mayorista.count, 4);
assert.equal(requested.byTier.mayorista.charged, 138000);
assert.equal(requested.count, 23);
assert.equal(requested.charged, 283000);
console.log('ok — desglose Público/Mayorista por pago, mixtas exclusivas y totales consistentes');
