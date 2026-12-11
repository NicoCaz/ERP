// Run: node --test-reporter=tap src/lib/caja-channel.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canUseCajaChannel } from './caja-channel.ts';

describe('canUseCajaChannel', () => {
	it('CAJERO_LOCAL only uses LOCAL', () => {
		assert.equal(canUseCajaChannel('CAJERO_LOCAL', 'LOCAL'), true);
		assert.equal(canUseCajaChannel('CAJERO_LOCAL', 'DISTRIBUIDORA'), false);
	});

	it('CAJERO_DISTRIBUIDORA only uses DISTRIBUIDORA', () => {
		assert.equal(canUseCajaChannel('CAJERO_DISTRIBUIDORA', 'DISTRIBUIDORA'), true);
		assert.equal(canUseCajaChannel('CAJERO_DISTRIBUIDORA', 'LOCAL'), false);
	});

	it('ADMIN uses both channels', () => {
		assert.equal(canUseCajaChannel('ADMIN', 'LOCAL'), true);
		assert.equal(canUseCajaChannel('ADMIN', 'DISTRIBUIDORA'), true);
	});

	it('PROPIETARIO uses both channels', () => {
		assert.equal(canUseCajaChannel('PROPIETARIO', 'LOCAL'), true);
		assert.equal(canUseCajaChannel('PROPIETARIO', 'DISTRIBUIDORA'), true);
	});

	it('unknown role uses no channel', () => {
		assert.equal(canUseCajaChannel('OTRO', 'LOCAL'), false);
		assert.equal(canUseCajaChannel('OTRO', 'DISTRIBUIDORA'), false);
	});
});
