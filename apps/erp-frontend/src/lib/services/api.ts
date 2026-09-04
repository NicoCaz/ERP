import { env } from '$env/dynamic/public';

export interface FetchOptions extends RequestInit {
	fetch?: typeof fetch;
	token?: string;
}

function createApiClient(baseUrl: string) {
	async function request<T>(path: string, options: FetchOptions = {}, method?: string, body?: unknown): Promise<T> {
		const customFetch = options.fetch || fetch;
		const headers = new Headers(options.headers);
		if (body !== undefined) {
			headers.set('Content-Type', 'application/json');
		}
		if (options.token) {
			headers.set('Authorization', `Bearer ${options.token}`);
		}

		const response = await customFetch(`${baseUrl}${path}`, {
			...options,
			method: method || options.method || 'GET',
			headers,
			body: body !== undefined ? JSON.stringify(body) : options.body
		});

		if (!response.ok) {
			let errorMsg = 'Error en la petición';
			try {
				const errorData = await response.json();
				errorMsg = errorData.message || errorData.error || errorMsg;
			} catch {}
			throw new Error(errorMsg);
		}

		if (response.status === 204) return {} as T;
		return response.json();
	}

	return {
		get: <T>(path: string, options?: FetchOptions) => request<T>(path, options, 'GET'),
		post: <T>(path: string, body?: unknown, options?: FetchOptions) => request<T>(path, options, 'POST', body),
		put: <T>(path: string, body?: unknown, options?: FetchOptions) => request<T>(path, options, 'PUT', body),
		patch: <T>(path: string, body?: unknown, options?: FetchOptions) => request<T>(path, options, 'PATCH', body),
		delete: <T>(path: string, options?: FetchOptions) => request<T>(path, options, 'DELETE')
	};
}

export const api = createApiClient(env.PUBLIC_API_URL || '/api');
export const cajaApi = createApiClient('/caja/api');

