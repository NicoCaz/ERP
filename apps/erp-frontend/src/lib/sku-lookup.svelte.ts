export type SkuConflict = {
	id: string;
	name: string;
	sku: string | null;
	isActive: boolean;
};

export function createSkuChecker(getExcludeId?: () => string | undefined) {
	let conflict = $state<SkuConflict | null>(null);
	let checking = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let abort: AbortController | undefined;

	function schedule(raw: string | undefined) {
		const sku = raw?.trim() ?? '';
		conflict = null;
		if (timer) clearTimeout(timer);
		abort?.abort();
		if (sku.length < 3) {
			checking = false;
			return;
		}
		timer = setTimeout(async () => {
			checking = true;
			const ac = new AbortController();
			abort = ac;
			try {
				const params = new URLSearchParams({ sku });
				const excludeId = getExcludeId?.();
				if (excludeId) params.set('excludeId', excludeId);
				const res = await fetch(`/catalogo/productos/sku-lookup?${params}`, { signal: ac.signal });
				if (!res.ok) return;
				const data = (await res.json()) as { product: SkuConflict | null };
				conflict = data.product;
			} catch (e) {
				if ((e as { name?: string }).name === 'AbortError') return;
			} finally {
				if (abort === ac) checking = false;
			}
		}, 350);
	}

	return {
		get conflict() {
			return conflict;
		},
		get checking() {
			return checking;
		},
		schedule
	};
}
