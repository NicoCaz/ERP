import type { BadgeVariant } from '$lib/components/ui/badge/index.js';

/** Estado de hoja de ruta → etiqueta + badge. Compartido por el listado y el detalle. */
export const ROUTE_STATUS: Record<string, { label: string; variant: BadgeVariant; class?: string }> = {
	PENDING: { label: 'Pendiente', variant: 'secondary' },
	IN_PROGRESS: { label: 'En Reparto', variant: 'default', class: 'bg-blue-600 hover:bg-blue-700' },
	COMPLETED: { label: 'Completado', variant: 'default', class: 'bg-green-600 hover:bg-green-700' },
	CANCELLED: { label: 'Cancelado', variant: 'destructive' }
};
