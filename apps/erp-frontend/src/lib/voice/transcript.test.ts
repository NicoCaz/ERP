import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { joinSpeech } from './transcript.ts';

describe('joinSpeech', () => {
	it('keeps every phrase, not only the last one', () => {
		assert.equal(
			joinSpeech(['agregale tres cajas de Quilmes', ' y dos fernet Branca para Marcos']),
			'agregale tres cajas de Quilmes y dos fernet Branca para Marcos'
		);
	});

	it('does not repeat phrases when the engine resends them growing (Android)', () => {
		assert.equal(joinSpeech(['cuánto', 'cuánto stock', 'Cuánto stock hay', 'de coca', 'de coca zero']), 'Cuánto stock hay de coca zero');
	});

	it('only treats whole words as a repeat', () => {
		assert.equal(joinSpeech(['dos', 'doscientos pesos']), 'dos doscientos pesos');
	});

	it('ignores empty results', () => {
		assert.equal(joinSpeech(['', '  ', 'hola ']), 'hola');
	});
});
