export const ROLES = ['PROPIETARIO', 'ADMIN', 'CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA'] as const;
export const ADMIN_ROLES: readonly string[] = ['PROPIETARIO', 'ADMIN'];
export const CAJA_ROLES: readonly string[] = ROLES;

export const ROLE_LABELS: Record<string, string> = {
	PROPIETARIO: 'Propietario',
	ADMIN: 'Administrador',
	CAJERO_LOCAL: 'Cajero Local',
	CAJERO_DISTRIBUIDORA: 'Cajero Distribuidora'
};

export const PAYMENT_LABELS: Record<string, string> = {
	CASH: 'Efectivo',
	CARD: 'Tarjeta',
	QR: 'QR',
	TRANSFER: 'Transferencia',
	ACCOUNT: 'Cuenta Corriente'
};

export const MOVEMENT_LABELS = {
	WITHDRAWAL: 'Retiro',
	SUPPLIER: 'Proveedor',
	SALARY: 'Sueldo'
} as const;
