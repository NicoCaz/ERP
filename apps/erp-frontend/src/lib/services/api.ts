/** Cajas → `/caja/api`. Mismo origen: la cookie httpOnly viaja sola. Sin body = GET, con body = POST. */
export async function cajaApi<T>(path: string, body?: unknown): Promise<T> {
	const res = await fetch(
		`/caja/api${path}`,
		body === undefined
			? undefined
			: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
	);
	if (!res.ok) {
		const data = await res.json().catch(() => null);
		throw new Error(data?.message || data?.error || 'Error en la petición');
	}
	return res.json();
}
