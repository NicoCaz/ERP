// Sin framework: el repo no tiene runner. Correr con (Node >= 22.6):
//   node src/lib/invoice-doc.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	buildInvoiceFilename,
	buildRepeatOrderWhatsAppUrl,
	computeVerifiableDiscount,
	resolveInvoiceDocMeta
} from './invoice-doc.ts';

describe('resolveInvoiceDocMeta', () => {
	it('renders FACTURA C with letter C when an invoice is issued', () => {
		const meta = resolveInvoiceDocMeta(
			{ id: 'ed7ebf9c-6aff-4188-ae2f-7a631b6aebe7', status: 'CONFIRMED' },
			{ isMock: false }
		);
		assert.deepEqual(meta, {
			kind: 'FACTURA_C',
			title: 'FACTURA C',
			letter: 'C',
			subtitle: null,
			isMock: false,
			isCancelled: false,
			showReceivedConform: false,
			orderCode: 'ED7EBF9C'
		});
	});

	it('marks mock Factura C clearly', () => {
		const meta = resolveInvoiceDocMeta(
			{ id: 'ed7ebf9c-6aff-4188-ae2f-7a631b6aebe7', status: 'CONFIRMED' },
			{ isMock: true }
		);
		assert.equal(meta.kind, 'FACTURA_C');
		assert.equal(meta.isMock, true);
		assert.equal(meta.showReceivedConform, false);
	});

	it('renders PRESUPUESTO for quotes', () => {
		const meta = resolveInvoiceDocMeta({ id: 'ed7ebf9c-6aff-4188-ae2f-7a631b6aebe7', status: 'QUOTE' }, null);
		assert.equal(meta.kind, 'PRESUPUESTO');
		assert.equal(meta.title, 'PRESUPUESTO');
		assert.equal(meta.showReceivedConform, false);
	});

	it('renders PRESUPUESTO for pending orders without invoice', () => {
		const meta = resolveInvoiceDocMeta(
			{ id: 'ed7ebf9c-6aff-4188-ae2f-7a631b6aebe7', status: 'PENDING' },
			null
		);
		assert.equal(meta.kind, 'PRESUPUESTO');
		assert.equal(meta.title, 'PRESUPUESTO');
		assert.equal(meta.letter, null);
		assert.equal(meta.subtitle, 'Documento no válido como factura');
		assert.equal(meta.showReceivedConform, false);
	});

	it('renders REMITO with received-conform block for confirmed/delivered orders without invoice', () => {
		const meta = resolveInvoiceDocMeta(
			{ id: 'ed7ebf9c-6aff-4188-ae2f-7a631b6aebe7', status: 'CONFIRMED' },
			null
		);
		assert.equal(meta.kind, 'REMITO');
		assert.equal(meta.title, 'REMITO');
		assert.equal(meta.showReceivedConform, true);
	});

	it('hides received-conform and marks cancelled when order is CANCELLED', () => {
		const meta = resolveInvoiceDocMeta(
			{ id: 'ed7ebf9c-6aff-4188-ae2f-7a631b6aebe7', status: 'CANCELLED' },
			null
		);
		assert.equal(meta.isCancelled, true);
		assert.equal(meta.showReceivedConform, false);
	});
});

describe('computeVerifiableDiscount (Option 1: hide on delivery surcharge)', () => {
	it('returns list subtotal and discount when real discount applies and reconciles', () => {
		const res = computeVerifiableDiscount(
			[
				{ quantity: 10, listPrice: 1000, unitPrice: 900 },
				{ quantity: 2, listPrice: 500, unitPrice: 500 }
			],
			10000
		);
		assert.deepEqual(res, { listSubtotal: 11000, discount: 1000 });
	});

	it('returns null when prices equal list price', () => {
		const res = computeVerifiableDiscount(
			[{ quantity: 12, listPrice: '7559.90', unitPrice: '7559.90' }],
			90718.8
		);
		assert.equal(res, null);
	});

	it('returns null when ANY item has delivery surcharge (unitPrice > listPrice)', () => {
		const res = computeVerifiableDiscount(
			[
				{ quantity: 10, listPrice: 1000, unitPrice: 1100 }, // +10% delivery surcharge
				{ quantity: 2, listPrice: 1000, unitPrice: 950 }
			],
			12900
		);
		assert.equal(res, null);
	});

	it('returns null when listPrice is missing or order total does not reconcile', () => {
		assert.equal(
			computeVerifiableDiscount([{ quantity: 2, listPrice: null, unitPrice: 500 }], 1000),
			null
		);
		assert.equal(
			computeVerifiableDiscount([{ quantity: 2, listPrice: 1000, unitPrice: 900 }], 2500),
			null
		);
	});
});

describe('filename and WhatsApp URL helpers', () => {
	it('builds clean PDF filename for Factura C and Remito', () => {
		assert.equal(
			buildInvoiceFilename({
				kind: 'FACTURA_C',
				invoiceNumber: '0001-00000247',
				orderCode: 'ED7EBF9C',
				clientName: 'ARENALES 2150 (Bar & Restó)'
			}),
			'SedeDeBebidas_FacturaC_0001-00000247_ARENALES_2150_Bar_Resto'
		);
		assert.equal(
			buildInvoiceFilename({
				kind: 'REMITO',
				invoiceNumber: null,
				orderCode: 'ED7EBF9C',
				clientName: 'Kiosco El Sol'
			}),
			'SedeDeBebidas_Remito_ED7EBF9C_Kiosco_El_Sol'
		);
	});

	it('builds prefilled WhatsApp repeat-order link', () => {
		const url = buildRepeatOrderWhatsAppUrl('ED7EBF9C');
		assert.match(url, /^https:\/\/wa\.me\/5492233051070\?text=/);
		assert.match(decodeURIComponent(url), /ED7EBF9C/);
	});
});
