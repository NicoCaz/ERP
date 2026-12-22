const UNCONFIRMED = 'No se confirmó la respuesta del servidor. Revisá los tickets/ventas antes de reintentar.';
const DEBT_UNCONFIRMED = 'No se confirmó el cobro. Reintentá con el mismo cliente, importe y medio de pago para no duplicarlo.';

/** Timeout or dropped connection, while sending or while reading the body: the sale may have been booked anyway. */
function isNetworkFailure(err: unknown): boolean {
	return err instanceof TypeError || (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError'));
}

/** Cajas → `/caja/api`. Mismo origen: la cookie httpOnly viaja sola. Sin body = GET, con body = POST. */
export async function cajaApi<T>(path: string, body?: unknown): Promise<T> {
	let res: Response;
	let data: { message?: string; error?: string } | null;
	try {
		res = await fetch(`/caja/api${path}`, {
			headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
			...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
			signal: AbortSignal.timeout(15000)
		});
		// También reconoce el login HTML si una pestaña vieja habla con un deploy anterior.
		if (res.status === 401 || (res.redirected && new URL(res.url).pathname === '/caja/login')) {
			throw new Error('Tu sesión venció. Iniciá sesión en otra pestaña y volvé a confirmar la venta.');
		}
		if (!res.headers.get('content-type')?.includes('application/json')) {
			if (path === '/pos/debts') throw new Error(DEBT_UNCONFIRMED);
			throw new Error('El servidor devolvió una respuesta inesperada. Revisá los tickets antes de repetir el cobro.');
		}
		data = await res.json();
	} catch (err) {
		if (isNetworkFailure(err)) throw new Error(path === '/pos/debts' ? DEBT_UNCONFIRMED : UNCONFIRMED);
		throw err;
	}
	if (!res.ok) {
		throw new Error(data?.message || data?.error || 'Error en la petición');
	}
	return data as T;
}
