<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Table from '$lib/components/ui/table';
	import PageHeader from '$lib/components/page-header.svelte';
	import SearchForm from '$lib/components/search-form.svelte';
	import SortHeader from '$lib/components/sort-header.svelte';
	import { page } from '$app/state';
	import { listParams } from '$lib/list-params';
	import { matchesQuery, sortRows } from '$lib/table-sort';
	import { RESTOCK_WINDOW_DAYS } from '$lib/restock.js';
	import { goto } from '$app/navigation';
	import { emptyLine, startPurchase } from '$lib/purchase';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// Supplier of the last purchase of each product, to order one supplier at a time.
	let supplier = $state('');
	let picked = $state<string[]>([]);
	const suppliers = $derived([...new Set(data.items.flatMap((i) => (i.lastSupplier && i.suggested > 0 ? [i.lastSupplier] : [])))].sort());
	type Item = (typeof data.items)[number];
	const SORTS: Record<string, (r: Item) => unknown> = {
		name: (r) => r.name,
		stock: (r) => r.stock,
		sold: (r) => r.sold,
		coverageDays: (r) => r.coverageDays,
		suggested: (r) => r.suggested
	};
	const lp = $derived(listParams(page.url));
	const rows = $derived(sortRows(data.items.filter((r) => (!supplier || r.lastSupplier === supplier) && matchesQuery(lp.q, r.name, r.sku)), SORTS[lp.order], lp.sort));
	const suggestions = $derived(rows.filter((item) => item.suggested > 0));
	const chosen = $derived(data.items.filter((item) => picked.includes(item.id)));
	const formatNumber = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });

	function exportSuggestions() {
		const lines = suggestions.map((item) =>
			`${item.name}${item.sku ? ` (${item.sku})` : ''} · ${item.suggested} × ${item.unitLabel}${item.counted ? '' : ' (stock sin cargar: revisar)'}`
		);
		const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
		const link = document.createElement('a');
		link.href = url;
		link.download = 'sugerencias-de-reposicion.txt';
		link.click();
		URL.revokeObjectURL(url);
	}

	function buildPurchase() {
		const items = chosen.map((i) => ({ ...emptyLine(), productId: i.id, quantity: Math.ceil(i.suggested) || '', price: i.lastCost ?? '' }));
		const from = [...new Set(chosen.map((i) => i.lastSupplier))];
		if (startPurchase(items, from.length === 1 ? (from[0] ?? '') : '')) goto('/inventario/compras/nuevo');
	}
</script>

<PageHeader
	title="Sugerencias de reposición"
	description={`Usa las ventas de los últimos ${RESTOCK_WINDOW_DAYS} días para estimar cuánto pedir para los próximos ${RESTOCK_WINDOW_DAYS}.`}
	back="/inventario"
>
	<Button onclick={exportSuggestions} disabled={suggestions.length === 0} variant="outline">
		Descargar lista para proveedor
	</Button>
</PageHeader>

<p class="mb-3 text-sm text-muted-foreground">
	La estimación usa el stock registrado. Si un producto figura "Sin cargar", contalo antes de pedir: la cantidad sugerida supone que no queda ninguno.
</p>

<SearchForm placeholder="Buscar producto o SKU..." total={rows.length} noun="producto" />

<div class="sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 bg-background py-2">
	{#if suppliers.length}
		<select bind:value={supplier} onchange={() => (picked = [])} aria-label="Proveedor" class="h-10 max-w-60 rounded-md border border-input bg-background px-3 text-sm">
			<option value="">Todos los proveedores</option>
			{#each suppliers as name (name)}<option value={name}>{name}</option>{/each}
		</select>
	{/if}
	{#if supplier && suggestions.length}
		<Button variant="outline" class="h-10" onclick={() => (picked = suggestions.map((i) => i.id))}>Marcar todo lo sugerido</Button>
	{/if}
	<Button class="h-10" disabled={chosen.length === 0} onclick={buildPurchase}>
		{chosen.length ? `Armar compra (${chosen.length})` : 'Marcá qué vas a comprar'}
	</Button>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head class="w-10"><span class="sr-only">Comprar</span></Table.Head>
				<Table.Head><SortHeader label="Producto" column="name" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Stock registrado" column="stock" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label={`Vendido en ${RESTOCK_WINDOW_DAYS} días`} column="sold" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Días de cobertura" column="coverageDays" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Cantidad sugerida" column="suggested" /></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each rows as item (item.id)}
				<Table.Row>
					<Table.Cell><input type="checkbox" class="size-5 align-middle" value={item.id} bind:group={picked} aria-label="Comprar {item.name}" /></Table.Cell>
					<Table.Cell>
						<div class="font-medium">{item.name}</div>
						<div class="text-xs text-muted-foreground">{item.lastSupplier ?? item.sku ?? item.unitLabel}</div>
					</Table.Cell>
					<Table.Cell class="text-right">{#if item.counted}{formatNumber.format(item.stock)}{:else}<a href="/inventario/conteo?q={encodeURIComponent(item.name.trim())}" class="underline underline-offset-4">Sin cargar</a>{/if}</Table.Cell>
					<Table.Cell class="text-right">{formatNumber.format(item.sold)}</Table.Cell>
					<Table.Cell class="text-right">
						{!item.counted ? '—' : item.coverageDays === null ? 'Sin ventas' : formatNumber.format(item.coverageDays)}
					</Table.Cell>
					<Table.Cell class="text-right font-medium">{formatNumber.format(item.suggested)}</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={6} class="h-24 text-center">
						No hay productos activos con gestión de stock.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
