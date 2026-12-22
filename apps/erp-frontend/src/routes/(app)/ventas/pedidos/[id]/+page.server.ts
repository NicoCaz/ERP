import { reportHandledError, userMessage } from '$lib/server/report-error';
import { redirect, fail } from '@sveltejs/kit';
import { orderService } from '$lib/server/orders';
import { settingsService } from '$lib/server/settings';
import { arcaService } from '$lib/server/arca';
import { BusinessError } from '$lib/server/catalog';
import { shouldEmitInvoice } from '$lib/pos-invoicing';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const { id } = params;

	try {
		const [order, settings] = await Promise.all([
			orderService.findById(id),
			settingsService.getSettings()
		]);
		return {
			order,
			settings
		};
	} catch (e) {
		reportHandledError(e);
		redirect(303, '/ventas/pedidos');
	}
};

export const actions: Actions = {
	updateStatus: async ({ params, request, locals }) => {
		const { id } = params;

		const data = await request.formData();
		const status = data.get('status')?.toString();

		if (!status) {
			return fail(400, { error: 'Estado inválido.' });
		}

		try {
			if (status === 'CANCELLED') {
				await orderService.cancelOrder(id, undefined, locals.user?.id);
			} else {
				await orderService.updateStatus(id, status as any);
			}
		} catch (err) {
			reportHandledError(err);
			return fail(err instanceof BusinessError ? err.status : 400, { error: userMessage(err, 'Error al actualizar el estado.') });
		}

		return { success: true };
	},

	deleteQuote: async ({ params }) => {
		try {
			await orderService.deleteQuote(params.id);
		} catch (err) {
			if (err instanceof BusinessError) return fail(err.status, { error: err.message });
			throw err;
		}
		redirect(303, '/ventas/pedidos');
	},

	// Factura un pedido ya cargado (o reintenta uno cuya factura quedó en ERROR).
	// emitFacturaC rechaza pedidos cancelados y los que ya tienen una ISSUED.
	facturar: async ({ params }) => {
		const order = await orderService.findById(params.id);
		if (!shouldEmitInvoice(order.payments, true)) {
			return fail(400, { error: 'Transferencia y cuenta corriente no se facturan.' });
		}
		try {
			await arcaService.emitFacturaC(order.id);
		} catch (err) {
			if (err instanceof BusinessError) return fail(err.status, { error: err.message });
			throw err;
		}
		return { success: true };
	}
};
