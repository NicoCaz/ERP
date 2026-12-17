// Sin framework: el repo no tiene runner. Correr con (Node >= 22.6):
//   node src/lib/invoice-doc.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	buildInvoiceFilename,
	buildQuoteWhatsAppUrl,
	buildRepeatOrderWhatsAppUrl,
	computeVerifiableDiscount,
	resolveInvoiceDocMeta,
	whatsAppPhone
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

describe('whatsAppPhone', () => {
	it('turns local Argentine mobile formats into wa.me digits', () => {
		assert.equal(whatsAppPhone('223 555-1234'), '5492235551234');
		assert.equal(whatsAppPhone('0223 15 555-1234'), '5492235551234');
		assert.equal(whatsAppPhone('15 555-1234'), '5492235551234'); // Mar del Plata local mobile
		assert.equal(whatsAppPhone('11 15 5555-1234'), '5491155551234');
		assert.equal(whatsAppPhone('+54 9 223 555-1234'), '5492235551234');
		assert.equal(whatsAppPhone('+54 223 555-1234'), '5492235551234');
	});

	it('returns null when the number cannot be trusted (WhatsApp then asks for the contact)', () => {
		assert.equal(whatsAppPhone(null), null);
		assert.equal(whatsAppPhone(''), null);
		assert.equal(whatsAppPhone('495-1234'), null);
	});
});

describe('buildQuoteWhatsAppUrl', () => {
	const quote = {
		clientName: 'LAUTARO LOCAL',
		orderCode: '45F5396E',
		total: '15594',
		items: [
			{ name: 'SIDRA DEL VALLE 720', quantity: 4, subtotal: '10396' },
			{ name: 'SIDRA DEL VALLE 720', quantity: 2, subtotal: '5198' }
		]
	};

	it('opens the client chat with one line per product (offer splits merged) and the total', () => {
		const url = new URL(buildQuoteWhatsAppUrl({ ...quote, phone: '223 555-1234' }));
		assert.equal(url.origin + url.pathname, 'https://wa.me/5492235551234');
		const text = url.searchParams.get('text') ?? '';
		assert.match(text, /Presupuesto #45F5396E/);
		assert.match(text, /6 x SIDRA DEL VALLE 720 — \$15\.594,00/);
		assert.equal(text.match(/SIDRA DEL VALLE/g)?.length, 1);
		assert.match(text, /Total: \$15\.594,00/);
	});

	it('without a usable phone lets WhatsApp pick the contact', () => {
		const url = new URL(buildQuoteWhatsAppUrl({ ...quote, phone: null }));
		assert.equal(url.origin + url.pathname, 'https://wa.me/');
		assert.match(url.searchParams.get('text') ?? '', /Total: \$15\.594,00/);
	});
});
