// Client-side fetch wrapper for the caja POS UI. Same-origin relative calls
// to /caja/api/* — auth is the httpOnly jwt cookie (verified server-side in
// hooks.server.ts), not a bearer token, so `token` here is a harmless no-op
// kept only so call sites built for the old cross-app API client still work.
const API_URL = '/caja/api';

export interface FetchOptions extends RequestInit {
	fetch?: typeof fetch;
	token?: string;
}

export const api = {
	async get<T>(path: string, options?: FetchOptions): Promise<T> {
		return request<T>(path, { ...options, method: 'GET' });
	},

	async post<T>(path: string, body: unknown, options?: FetchOptions): Promise<T> {
		return request<T>(path, {
			...options,
			method: 'POST',
			body: JSON.stringify(body)
		});
	},

	async patch<T>(path: string, body: unknown, options?: FetchOptions): Promise<T> {
		return request<T>(path, {
			...options,
			method: 'PATCH',
			body: JSON.stringify(body)
		});
	}
};

async function request<T>(path: string, options: FetchOptions = {}): Promise<T> {
	const customFetch = options.fetch || fetch;

	const headers = new Headers(options.headers);
	headers.set('Content-Type', 'application/json');

	const url = `${API_URL}${path}`;

	const response = await customFetch(url, {
		...options,
		headers
	});

	if (!response.ok) {
		let errorMsg = 'Error en la petición';
		try {
			const errorData = await response.json();
			errorMsg = errorData.message || errorData.error || errorMsg;
		} catch {
			// fallback
		}
		throw new Error(errorMsg);
	}

	if (response.status === 204) {
		return {} as T;
	}

	return response.json();
}
