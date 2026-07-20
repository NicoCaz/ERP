import { env } from '$env/dynamic/public';

const API_URL = env.PUBLIC_API_URL || 'http://127.0.0.1:3000/api';

export interface FetchOptions extends RequestInit {
	fetch?: typeof fetch;
	token?: string;
}

export const api = {
	async get<T>(path: string, options?: FetchOptions): Promise<T> {
		return request<T>(path, { ...options, method: 'GET' });
	},

	async post<T>(path: string, body: any, options?: FetchOptions): Promise<T> {
		return request<T>(path, {
			...options,
			method: 'POST',
			body: JSON.stringify(body)
		});
	},

	async put<T>(path: string, body: any, options?: FetchOptions): Promise<T> {
		return request<T>(path, {
			...options,
			method: 'PUT',
			body: JSON.stringify(body)
		});
	},

	async patch<T>(path: string, body: any, options?: FetchOptions): Promise<T> {
		return request<T>(path, {
			...options,
			method: 'PATCH',
			body: JSON.stringify(body)
		});
	},

	async delete<T>(path: string, options?: FetchOptions): Promise<T> {
		return request<T>(path, { ...options, method: 'DELETE' });
	}
};

async function request<T>(path: string, options: FetchOptions = {}): Promise<T> {
	const customFetch = options.fetch || fetch;
	
	const headers = new Headers(options.headers);
	headers.set('Content-Type', 'application/json');
	
	if (options.token) {
		headers.set('Authorization', `Bearer ${options.token}`);
	}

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

	// Si es un 204 No Content, no intentamos parsear JSON
	if (response.status === 204) {
		return {} as T;
	}

	return response.json();
}
