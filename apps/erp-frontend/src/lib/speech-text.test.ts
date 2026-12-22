import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toSpeechText, toSpokenReply } from './speech-text.ts';

describe('toSpeechText', () => {
	it('reads tables as sentences, without bars or dashes', () => {
		const s = toSpeechText('Precios:\n\n| Producto | Precio |\n|---|:---:|\n| **Branca 1L** | $15.400 |\n| Quilmes | $3.200 |');
		assert.equal(s, 'Precios: Producto, Precio. Branca 1L, 15.400 pesos. Quilmes, 3.200 pesos.');
	});

	it('still reads plain amounts and lists', () => {
		assert.equal(toSpeechText('- **Coca**: $4.999\n- Hielo: $900'), 'Coca: 4.999 pesos Hielo: 900 pesos');
	});
});

describe('toSpokenReply', () => {
	it('keeps short replies whole', () => {
		assert.equal(toSpokenReply('Hay 21 unidades.'), 'Hay 21 unidades.');
	});

	it('cuts long replies at a sentence and says the rest is on screen', () => {
		const s = toSpokenReply('Una frase de prueba bastante larga. '.repeat(60));
		assert.ok(s.length < 700);
		assert.match(s, /larga\. El resto está en pantalla\.$/);
	});
});
