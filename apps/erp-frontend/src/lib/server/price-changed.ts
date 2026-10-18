/** true solo si ya había precio y el valor cambió (2 decimales). Alta de producto no alerta. */
export function priceChanged(prev: string | number | null | undefined, next: string | number) {
	if (prev == null || prev === '') return false;
	return Number(prev).toFixed(2) !== Number(next).toFixed(2);
}

if (process.argv[1]?.endsWith('price-changed.ts')) {
	const assert = (c: boolean) => {
		if (!c) throw new Error('priceChanged');
	};
	assert(priceChanged(null, 10) === false);
	assert(priceChanged('', 10) === false);
	assert(priceChanged('10.00', 10) === false);
	assert(priceChanged('10.5', '10.50') === false);
	assert(priceChanged('10.00', 12) === true);
	console.log('ok');
}
