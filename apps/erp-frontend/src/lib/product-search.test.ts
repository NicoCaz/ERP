import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { productSearchText, searchByText, searchTokens } from './product-search.ts';

// Real names and categories from the shop's catalogue.
const catalogue = [
	['BRANCA 1L', 'Aperitivos y licores'], ['BRANCA 450ML', 'Aperitivos y licores'], ['BRANCA 750ML', 'Aperitivos y licores'], ['FERNET BRANCA MINI', 'Aperitivos y licores'],
	['FERNET 1882 750ML', 'Aperitivos y licores'], ['COCA COLA 1.500L', 'Gaseosas'], ['COCA COLA ZERO 1.500L', 'Gaseosas'],
	['COCA COLA 2.250', 'Gaseosas'], ['COCA 500ML', 'Gaseosas'], ['SCHWEPPES TONICA 1.5L', 'Gaseosas'],
	['QUILMES 1L', 'Cervezas'], ['QUILMES STONE 1 LITRO', 'Cervezas'], ['QUILMES 473ML', 'Cervezas'],
	['HEINEKEN 473ML', 'Cervezas'], ['BRAHMA LIMON 473', 'Cervezas'], ['BRAHMA 710ML', 'Cervezas'], ['ACEITE CAÑUELAS', 'Almacen'], ['9 de oro Frutilla', 'Almacen']
].map(([name, category]) => ({ name, category: { name: category } }));
const find = (query: string) => searchByText(catalogue, query, productSearchText).matches.map((p) => p.name);

describe('searchTokens', () => {
	it('reads sizes the same way however they are said or written', () => {
		for (const s of ['litro y medio', 'un litro y medio', 'uno y medio', '1 litro y medio', '1.5', '1,5 litros', '1.500', '1.5L', '1500ml', '1.500L'])
			assert.deepEqual(searchTokens(`coca ${s}`), ['coca', '1500'], s);
		for (const s of ['dos litros y cuarto', '2 y cuarto', '2 y 25', '2 con 25', '2.250', '2,25', 'dos veinticinco'])
			assert.deepEqual(searchTokens(`coca ${s}`), ['coca', '2250'], s);
		for (const s of ['de litro', 'un litro', '1L', '1 LTRO', '1000 ml', '1LITRO']) assert.deepEqual(searchTokens(`coca ${s}`), ['coca', '1000'], s);
		for (const s of ['medio litro', '500ml', '500 cc', '500']) assert.deepEqual(searchTokens(`coca ${s}`), ['coca', '500'], s);
		for (const s of ['tres cuartos', '750', '750 ml']) assert.deepEqual(searchTokens(`branca ${s}`), ['branca', '750'], s);
		assert.deepEqual(searchTokens('coca dos litros y medio'), ['coca', '2500']);
	});

	it('leaves brand numbers alone', () => {
		assert.deepEqual(searchTokens('9 de oro'), ['9', 'oro']);
		assert.deepEqual(searchTokens('fernet 1882'), ['fernet', '1882']);
		assert.deepEqual(searchTokens('7 up'), ['7', 'up']);
	});
});

describe('searchByText', () => {
	it('ignores accents and case', () => {
		assert.deepEqual(find('limón'), ['BRAHMA LIMON 473']);
		assert.deepEqual(find('schweppes tónica'), ['SCHWEPPES TONICA 1.5L']);
		assert.deepEqual(find('canuelas'), ['ACEITE CAÑUELAS']);
	});

	it('finds the size that was dictated', () => {
		assert.deepEqual(find('coca zero litro y medio'), ['COCA COLA ZERO 1.500L']);
		assert.deepEqual(find('quilmes de litro').sort(), ['QUILMES 1L', 'QUILMES STONE 1 LITRO']);
		assert.deepEqual(find('fernet branca tres cuartos'), ['BRANCA 750ML']);
	});

	it('knows every Branca is a fernet, not only the mini', () => {
		assert.deepEqual(find('fernet branca').sort(), ['BRANCA 1L', 'BRANCA 450ML', 'BRANCA 750ML', 'FERNET BRANCA MINI']);
	});

	it('tolerates misheard brands and plurals', () => {
		assert.deepEqual(find('heinequen'), ['HEINEKEN 473ML']);
		assert.equal(find('cervezas quilmez').length, 3);
		assert.equal(find('cocacola').length, 3);
	});

	it('falls back to the nearest products when the size does not exist', () => {
		assert.deepEqual(find('quilmes 710').sort(), ['QUILMES 1L', 'QUILMES 473ML', 'QUILMES STONE 1 LITRO']);
		assert.equal(find('coca dos y medio').length, 4);
	});

	it('reports words that match nothing and never matches on nothing', () => {
		const r = searchByText(catalogue, 'fernet rutini', productSearchText);
		assert.deepEqual(r.unknown, ['rutini']);
		assert.deepEqual(find('xyzxyz'), []);
	});
});
