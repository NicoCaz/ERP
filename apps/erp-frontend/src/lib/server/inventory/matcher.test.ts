import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { matchProduct } from './matcher.ts';

const catalogue = ['FERNET BRANCA MINI', 'BRANCA 450ML', 'BRANCA 750ML', 'BRANCA 1L', 'COCA COLA 2.250', 'COCA COLA 1.500L', 'COCA COLA ZERO 1.500L', 'CALLIA MALBEC', 'QUILMES 473ML', 'QUILMES STOUT 473ML', 'QUILMES 1L', 'SKYY RASPBERRY 700ML'].map((name) => ({ id: name, name, sku: null, barcode: null }));
const match = (raw: string) => matchProduct(raw, catalogue);

describe('matchProduct', () => {
	it('picks the size written on the invoice, not another one of the brand', () => {
		assert.equal(match('FERNET BRANCA 6X750ML'), 'BRANCA 750ML');
		assert.equal(match('FERNET BRANCA 12 X 450 CC'), 'BRANCA 450ML');
		assert.equal(match('FERNET BRANCA 1L'), 'BRANCA 1L');
		assert.equal(match('COCA COLA 2,25 LTS X 6'), 'COCA COLA 2.250');
		assert.equal(match('QUILMES LATA 24X473'), 'QUILMES 473ML');
	});

	it('leaves the row to the person when the size or the brand is not in the catalogue', () => {
		assert.equal(match('FERNET BRANCA 6X200ML'), null);
		assert.equal(match('CHOCOLATE BONAFIDE C/MANI 20X30GR'), null);
		assert.equal(match('CAJA X 6'), null);
		assert.equal(match(''), null);
	});

	it('ignores accents and extra words, not unknown products', () => {
		const longNames = [{ id: 'q', name: 'Cerveza Quilmes Clásica 1L' }, { id: 'f', name: 'Fernet Branca 750ml' }];
		assert.equal(matchProduct('CERVEZA QUILMES CLASICA 1L', longNames), 'q');
		assert.equal(matchProduct('QUILMES 1L', longNames), 'q');
		assert.equal(matchProduct('VINO TINTO MALBEC RESERVA DESCONOCIDO 750', longNames), null);
	});

	it('takes an exact name, SKU or barcode', () => {
		const withCodes = [{ id: 'a', name: 'Vino', sku: 'S12', barcode: '7790001' }, ...catalogue];
		assert.equal(matchProduct('s12', withCodes), 'a');
		assert.equal(matchProduct('7790001', withCodes), 'a');
		assert.equal(matchProduct('callia malbec', withCodes), 'CALLIA MALBEC');
	});
});
