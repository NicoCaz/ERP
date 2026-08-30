// Autochequeo de las reglas fiscales del POS. Sin framework, sin deps:
//   node scripts/check-pos-invoicing.mjs
import assert from 'node:assert/strict';
import {
  shouldEmitInvoice,
  hasElectronicPayment,
  argentineDayRangeUtc,
  todayInArgentina,
} from '../src/lib/pos-invoicing.js';

const cash = [{ method: 'CASH', amount: 1000 }];
const card = [{ method: 'CARD', amount: 1000 }];
const qr = [{ method: 'QR', amount: 1000 }];
const mixed = [
  { method: 'CASH', amount: 600 },
  { method: 'CARD', amount: 400 },
];

// Electronico => obligatorio, incluso si el cliente pide lo contrario.
assert.equal(shouldEmitInvoice(card, false), true, 'tarjeta debe facturar siempre');
assert.equal(shouldEmitInvoice(card, undefined), true, 'tarjeta sin flag debe facturar');
assert.equal(shouldEmitInvoice(qr, false), true, 'QR debe facturar siempre');
assert.equal(shouldEmitInvoice(mixed, false), true, 'mixto con tarjeta debe facturar');

// Efectivo puro => decide el operador.
assert.equal(shouldEmitInvoice(cash, false), false, 'efectivo sin pedido no factura');
assert.equal(shouldEmitInvoice(cash, undefined), false, 'efectivo sin flag no factura');
assert.equal(shouldEmitInvoice(cash, true), true, 'efectivo con pedido factura');

// Un tramo electronico en 0 no obliga (split donde el cajero puso todo en efectivo).
assert.equal(
  shouldEmitInvoice(
    [
      { method: 'CASH', amount: 1000 },
      { method: 'CARD', amount: 0 },
    ],
    false,
  ),
  false,
  'tramo tarjeta en 0 no obliga',
);
assert.equal(hasElectronicPayment(cash), false);

// Ventana del dia argentino: arranca 03:00 UTC y dura 24h.
const { from, to } = argentineDayRangeUtc('2026-08-30');
assert.equal(from.toISOString(), '2026-08-30T03:00:00.000Z');
assert.equal(to.toISOString(), '2026-08-31T03:00:00.000Z');

// Una venta de las 22:00 ART del 30 (= 01:00 UTC del 31) cae en el dia 30.
const lateSale = new Date('2026-08-31T01:00:00.000Z');
assert.ok(lateSale >= from && lateSale < to, 'venta nocturna debe caer en el dia argentino correcto');
assert.equal(todayInArgentina(lateSale), '2026-08-30');

// Y una de las 00:30 ART del 31 (= 03:30 UTC del 31) ya no.
const afterMidnight = new Date('2026-08-31T03:30:00.000Z');
assert.ok(afterMidnight >= to, 'pasada la medianoche argentina cambia el dia');
assert.equal(todayInArgentina(afterMidnight), '2026-08-31');

assert.throws(() => argentineDayRangeUtc('nope'), /Fecha invalida/);
// La validacion vive adentro de argentineDayRangeUtc: tambien rechaza formatos casi-validos.
assert.throws(() => argentineDayRangeUtc('2026-8-3'), /Fecha invalida/);

console.log('ok — reglas de comprobante y ventana de dia argentino');
