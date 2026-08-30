// Autochequeo del armado de los resumenes diarios. Sin framework, sin base:
//   node scripts/check-day-report.mjs
import assert from 'node:assert/strict';
import { buildAllSalesCsv, buildDetailedCsv, cell, docNumber, issuedDoc } from '../src/lib/day-report.js';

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

// --- resumen de todas las ventas ---
const all = buildAllSalesCsv(sales, '2026-08-30', 'Sede de Bebidas');
const allLines = all.split('\n');

assert.ok(allLines[1] === 'Resumen del dia,30/08/2026', `encabezado: ${allLines[1]}`);
// Las tres ventas aparecen, incluida la nocturna que en UTC cae al dia siguiente.
assert.ok(all.includes('11,19:04,'), 'venta 11 con hora argentina');
assert.ok(all.includes('12,20:30,'), 'venta 12 con hora argentina');
assert.ok(all.includes('13,22:10,'), 'venta 13 nocturna con hora argentina');

// Totales: 1000 efectivo, 2200 tarjeta (cobrado), 500.50 QR, 200 recargo.
const totalsLine = allLines.find((l) => l.startsWith('TOTALES'));
assert.ok(totalsLine, 'falta la fila TOTALES');
assert.equal(
  totalsLine,
  'TOTALES,,,,1000.00,2200.00,500.50,200.00,3500.50,3700.50,',
  `totales mal calculados: ${totalsLine}`,
);
assert.ok(all.includes('Ventas,3'));
assert.ok(all.includes('Con comprobante,1'));
assert.ok(all.includes('Sin comprobante,2'));
// La fallida se marca como PENDIENTE, no como si no se hubiera intentado.
assert.ok(all.includes(',PENDIENTE'), 'la emision fallida debe figurar PENDIENTE');
assert.ok(all.includes('0001-00000007'), 'la emitida muestra su numero');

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
const empty = buildAllSalesCsv([], '2026-08-30', 'Sede de Bebidas');
assert.ok(empty.includes('TOTALES,,,,0.00,0.00,0.00,0.00,0.00,0.00,'));
assert.ok(empty.includes('Ventas,0'));
assert.ok(buildDetailedCsv([], '2026-08-30', 'Sede de Bebidas').includes('Comprobantes,0'));

console.log('ok — resumen del dia y resumen detallado');
