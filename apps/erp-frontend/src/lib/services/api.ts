/** Cajas → `/caja/api`. Mismo origen: la cookie httpOnly viaja sola. Sin body = GET, con body = POST. */
export async function cajaApi<T>(path: string, body?: unknown): Promise<T> {
	let res: Response;
	try {
		res = await fetch(`/caja/api${path}`, {
			headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
			...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
			signal: AbortSignal.timeout(15000)
		});
	} catch (err) {
		// Timeout or dropped connection: the sale may have been booked anyway.
		if (err instanceof TypeError || (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError'))) {
			throw new Error('No se confirmó la respuesta del servidor. Revisá Tickets (F5) antes de reintentar.');
		}
		throw err;
	}
	// También reconoce el login HTML si una pestaña vieja habla con un deploy anterior.
	if (res.status === 401 || (res.redirected && new URL(res.url).pathname === '/caja/login')) {
		throw new Error('Tu sesión venció. Iniciá sesión en otra pestaña y volvé a confirmar la venta.');
	}
	if (!res.headers.get('content-type')?.includes('application/json')) {
		throw new Error('El servidor devolvió una respuesta inesperada. Revisá los tickets antes de repetir el cobro.');
	}
	const data = await res.json();
	if (!res.ok) {
		throw new Error(data?.message || data?.error || 'Error en la petición');
	}
	return data;
}
