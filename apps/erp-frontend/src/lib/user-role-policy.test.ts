// Run with (Node >= 22.6): node --test-reporter=tap src/lib/user-role-policy.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { userChangeError, userCreateError } from './user-role-policy.ts';

const owner = { id: 'o1', role: 'PROPIETARIO' };
const admin = { id: 'a1', role: 'ADMIN' };
const cashier = { id: 'c1', role: 'CAJERO_LOCAL', isActive: true };
const otherOwner = { id: 'o2', role: 'PROPIETARIO', isActive: true };

describe('userChangeError', () => {
	it('lets an ADMIN change a cashier role (previous behavior)', () => {
		assert.equal(userChangeError(admin, cashier, { role: 'CAJERO_DISTRIBUIDORA' }, 1), null);
	});

	it('rejects a non-owner assigning PROPIETARIO', () => {
		assert.match(userChangeError(admin, cashier, { role: 'PROPIETARIO' }, 1) ?? '', /propietario/i);
	});

	it('rejects a non-owner removing PROPIETARIO', () => {
		assert.match(userChangeError(admin, otherOwner, { role: 'ADMIN' }, 2) ?? '', /propietario/i);
	});

	it('lets an owner assign PROPIETARIO', () => {
		assert.equal(userChangeError(owner, cashier, { role: 'PROPIETARIO' }, 1), null);
	});

	it('rejects changing your own role', () => {
		assert.match(userChangeError(owner, { ...owner, isActive: true }, { role: 'ADMIN' }, 2) ?? '', /tu propio rol/);
	});

	it('rejects deactivating yourself', () => {
		assert.match(userChangeError(admin, { ...admin, isActive: true }, { isActive: false }, 1) ?? '', /desactivarte/);
	});

	it('rejects demoting the last active owner', () => {
		assert.match(userChangeError(owner, otherOwner, { role: 'ADMIN' }, 1) ?? '', /al menos un propietario/);
	});

	it('rejects deactivating the last active owner', () => {
		assert.match(userChangeError(owner, otherOwner, { isActive: false }, 1) ?? '', /al menos un propietario/);
	});

	it('lets an owner demote another owner when one remains', () => {
		assert.equal(userChangeError(owner, otherOwner, { role: 'ADMIN' }, 2), null);
	});
	it('rejects a non-owner deactivating an owner', () => {
		assert.match(userChangeError(admin, otherOwner, { isActive: false }, 2) ?? '', /propietario/i);
	});
	it('rejects a non-owner resetting an owner password', () => {
		assert.match(userChangeError(admin, otherOwner, { password: 'secret1' }, 2) ?? '', /propietario/i);
	});

	it('lets an ADMIN reset a cashier password (previous behavior)', () => {
		assert.equal(userChangeError(admin, cashier, { password: 'secret1' }, 1), null);
	});

	it('rejects a non-owner creating an owner', () => {
		assert.match(userCreateError(admin, 'PROPIETARIO') ?? '', /propietario/i);
	});

	it('lets an ADMIN create a cashier and an owner create an owner', () => {
		assert.equal(userCreateError(admin, 'CAJERO_LOCAL'), null);
		assert.equal(userCreateError(owner, 'PROPIETARIO'), null);
	});
});
