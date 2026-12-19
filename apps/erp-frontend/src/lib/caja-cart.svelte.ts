type Line<P> = { product: P | null; quantity: number; unitPrice: number };

/** Buscador con debounce + carrito, compartido por la caja local y la distribuidora. */
export class Cart<P extends { id: string }, L extends Line<P>> {
	query = $state('');
	results = $state<P[]>([]);
	isSearching = $state(false);
	items = $state<L[]>([]);
	/** Suma a precio de línea, sin ofertas. */
	total = $derived(this.items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0));

	#requestSeq = 0;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#fetch: (query: string) => Promise<P[]>;
	#onResults?: (results: P[], query: string) => void;

	/** `onResults` corre con cada búsqueda resuelta (la caja local agrega sola un barcode escaneado). */
	constructor(fetchResults: (query: string) => Promise<P[]>, onResults?: (results: P[], query: string) => void) {
		this.#fetch = fetchResults;
		this.#onResults = onResults;
	}

	debounceSearch(delay = 200) {
		clearTimeout(this.#timer);
		const seq = ++this.#requestSeq;
		const query = this.query.trim();
		this.#timer = setTimeout(async () => {
			if (!query) {
				this.isSearching = false;
				this.results = [];
				return;
			}
			this.isSearching = true;
			try {
				const results = await this.#fetch(query);
				if (seq !== this.#requestSeq || query !== this.query.trim()) return;
				this.results = results;
				this.#onResults?.(this.results, query);
			} catch {
				if (seq !== this.#requestSeq) return;
				this.results = [];
			} finally {
				if (seq === this.#requestSeq) this.isSearching = false;
			}
		}, delay);
	}

	/** Suma uno si el producto ya está; si no, agrega `line`. Limpia el buscador. */
	add(product: P, line: L, clearOnlyIfQuery?: string) {
		const existing = this.items.find((i) => i.product?.id === product.id);
		if (existing) existing.quantity += 1;
		else this.items.push(line);
		if (clearOnlyIfQuery === undefined || this.query.trim() === clearOnlyIfQuery) {
			this.query = '';
			this.results = [];
		}
	}

	setQuantity(index: number, qty: number) {
		if (qty <= 0) this.items.splice(index, 1);
		else this.items[index].quantity = qty;
	}

	remove(index: number) {
		this.items.splice(index, 1);
	}

	clear() {
		this.items = [];
	}
}
