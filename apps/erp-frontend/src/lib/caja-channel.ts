export type CajaChannel = 'LOCAL' | 'DISTRIBUIDORA';

/**
 * Which caja channel a role may operate. Mirrors the page redirects in
 * hooks.server.ts: CAJERO_LOCAL never reaches /caja/distribuidora,
 * CAJERO_DISTRIBUIDORA only reaches it, admins reach both.
 */
export function canUseCajaChannel(role: string, channel: CajaChannel): boolean {
	if (role === 'CAJERO_LOCAL') return channel === 'LOCAL';
	if (role === 'CAJERO_DISTRIBUIDORA') return channel === 'DISTRIBUIDORA';
	return role === 'ADMIN' || role === 'PROPIETARIO';
}
