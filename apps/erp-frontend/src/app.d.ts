// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
import type { SessionUser } from '$lib/server/auth';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			user: SessionUser | null;
		}
		// interface PageData {}
		interface PageState {
			/** Producto abierto en el modal de la lista de productos (shallow routing). */
			product?: import('./routes/(app)/catalogo/productos/[id]/$types').PageData;
		}
		// interface Platform {}
	}
}

export {};
