import type { Debtor, DebtorAction, DebtorDetail } from '../deudores';
import { toCents } from '../checkout-guards.ts';

export type Register = { sessionId: string; cajaNumber: number };

export function debtorService(register?: Register) {
	const endpoint = register ? '/caja/api/deudores' : '/api/deudores';

	async function request<T>(params: string, action?: DebtorAction): Promise<T> {
		let response: Response;
		let data;
		try {
			response = await fetch(endpoint + params, {
				headers: { Accept: 'application/json', ...(action && { 'Content-Type': 'application/json' }) },
				...(action && { method: 'POST', body: JSON.stringify({ ...action, ...register }) }),
				signal: AbortSignal.timeout(15000)
			});
			if (!response.redirected) data = await response.json();
		} catch {
			throw new Error(action
				? 'Sin confirmación. Reintentar sin cambiar los datos evita duplicar la operación.'
				: 'No se pudo consultar la cuenta. Verifique la conexión.');
		}
		if (response.redirected || response.status === 401) throw new Error('Sesión vencida. Vuelva a iniciar sesión.');
		if (!response.ok) throw new Error(data?.message || 'No se pudo completar la operación.');
		return data;
	}

	return {
		search: (query: string) => request<Debtor[]>('?q=' + encodeURIComponent(query.trim())),
		detail: (id: string) => request<DebtorDetail>('?clientId=' + encodeURIComponent(id)),
		save: (action: DebtorAction) => request<{ clientId: string }>('', action)
	};
}

export function containerStatus(quantity: number) {
	if (!quantity) return 'Sin pendientes';
	if (quantity < 0) return `${-quantity} a favor del cliente`;
	return quantity === 1 ? '1 pendiente' : `${quantity} pendientes`;
}

export function isOverdue(client: Debtor, today: string) {
	return client.balance > 0 && !!client.dueDate && client.dueDate < today;
}

export function accountGroups(clients: Debtor[], today: string) {
	function group(title: string, accounts: Debtor[], sign = 1) {
		const cents = accounts.reduce((sum, c) => sum + Math.max(0, sign * toCents(c.balance)), 0);
		return { title, clients: accounts, total: cents / 100 };
	}
	const outstanding = clients.filter(c => c.balance > 0 && !c.uncollectible);
	return [
		group('Por cobrar', outstanding),
		group('Vencidas', outstanding.filter(c => isOverdue(c, today))),
		group('A favor', clients.filter(c => c.balance < 0), -1),
		group('Incobrables', clients.filter(c => c.uncollectible))
	];
}
