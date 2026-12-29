<script lang="ts">
	import { page } from "$app/state";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge, type BadgeVariant } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import FileTextIcon from "@lucide/svelte/icons/file-text";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import SortHeader from "$lib/components/sort-header.svelte";
	import { formatDateTime, formatMoney } from "$lib/format-price";

	// La busqueda y el paginado son server-side: la lista entera no entra en una pagina.
	let { data } = $props();

	const STATUS: Record<string, { label: string; variant: BadgeVariant; class?: string }> = {
		QUOTE: { label: 'Presupuesto', variant: 'outline' },
		PENDING: { label: 'Borrador', variant: 'secondary' },
		CONFIRMED: { label: 'Confirmado', variant: 'default', class: 'bg-blue-600 hover:bg-blue-700' },
		DELIVERED: { label: 'Entregado', variant: 'default', class: 'bg-green-600 hover:bg-green-700' },
		CANCELLED: { label: 'Cancelado', variant: 'destructive' }
	};

	const SOURCES = [
		{ id: 'ALL', label: 'Todas las cajas' },
		{ id: 'CAJA_1', label: 'Caja 1' },
		{ id: 'CAJA_2', label: 'Caja 2' },
		{ id: 'CAJA_3', label: 'Caja 3' },
		{ id: 'DISTRIBUIDORA', label: 'Caja Distribuidora' },
		{ id: 'BO', label: 'Backoffice' }
	] as const;

	const TIERS = [
		{ id: 'ALL', label: 'Todas las listas' },
		{ id: 'MINORISTA', label: 'Minorista' },
		{ id: 'MAYORISTA', label: 'Mayorista' }
	] as const;

	const STATUS_FILTERS = [
		{ id: 'ALL', label: 'Todos' },
		...(['QUOTE', 'PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'] as const).map((id) => ({ id, label: STATUS[id].label }))
	];

	function filterHref(newSource?: string, newTier?: string, newStatus?: string) {
		const p = new URLSearchParams(page.url.searchParams);
		p.delete('page');
		if (newStatus !== undefined) {
			if (newStatus === 'ALL') p.delete('status');
			else p.set('status', newStatus);
		}
		if (newSource !== undefined) {
			if (newSource === 'ALL') p.delete('source');
			else p.set('source', newSource);
		}
		if (newTier !== undefined) {
			if (newTier === 'ALL') p.delete('tier');
			else p.set('tier', newTier);
		}
		const str = p.toString();
		return `${page.url.pathname}${str ? '?' + str : ''}`;
	}

	const clearDatesHref = $derived.by(() => {
		const p = new URLSearchParams(page.url.searchParams);
		for (const key of ['from', 'to', 'page']) p.delete(key);
		return `?${p}`;
	});

	function getOrderSource(order: any): { label: string; class: string } {
		if (order.channel === 'LOCAL') {
			const cajaNum = order.cashSession?.cajaNumber ?? 1;
			return { label: `Caja ${cajaNum}`, class: 'border-border text-muted-foreground bg-muted/50' };
		}
		if (order.channel === 'DISTRIBUIDORA' && order.cashSessionId) {
			return { label: 'Caja Distribuidora', class: 'border-border text-muted-foreground bg-muted/50' };
		}
		return { label: 'Backoffice', class: 'border-border text-muted-foreground bg-muted/50' };
	}

	function getOrderTier(order: any): { label: string; class: string } {
		if (order.priceTier?.name === 'Mayorista' || order.priceTier?.isDefault === false) {
			return { label: 'Mayorista', class: 'border-border text-muted-foreground bg-muted/50' };
		}
		return { label: 'Minorista', class: 'border-border text-muted-foreground bg-muted/50' };
	}
</script>

<PageHeader title="Ventas y pedidos" description="Todas las ventas de la caja y los pedidos." class="mb-4">
	<Button variant="outline" href="/ventas/resumen">
		<FileTextIcon class="mr-2 h-4 w-4" />
		Cierre diario
	</Button>
	{#if data.user?.role !== 'ADMIN'}
		<Button href="/ventas/pedidos/nuevo">
			<PlusIcon class="mr-2 h-4 w-4" />
			Nuevo Pedido B2B
		</Button>
	{/if}
</PageHeader>

<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3 mb-2">
	<div class="flex flex-wrap items-center gap-1.5">
		<span class="text-xs font-semibold text-muted-foreground mr-1">Caja:</span>
		{#each SOURCES as s}
			<a
				href={filterHref(s.id, undefined)}
				class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors {data.source === s.id
					? 'bg-primary text-primary-foreground font-semibold shadow-sm'
					: 'bg-muted text-muted-foreground hover:bg-muted/80'}"
			>
				{s.label}
			</a>
		{/each}
	</div>

	<div class="flex flex-wrap items-center gap-1.5">
		<span class="text-xs font-semibold text-muted-foreground mr-1">Lista:</span>
		{#each TIERS as t}
			<a
				href={filterHref(undefined, t.id)}
				class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors {data.tier === t.id
					? 'bg-primary text-primary-foreground font-semibold shadow-sm'
					: 'bg-muted text-muted-foreground hover:bg-muted/80'}"
			>
				{t.label}
			</a>
		{/each}
	</div>
</div>

<div class="flex flex-col gap-3 border-b pb-3 mb-2 sm:flex-row sm:items-center sm:justify-between">
	<div class="flex flex-wrap items-center gap-1.5">
		<span class="text-xs font-semibold text-muted-foreground mr-1">Estado:</span>
		{#each STATUS_FILTERS as st}
			<a
				href={filterHref(undefined, undefined, st.id)}
				aria-current={data.status === st.id ? 'true' : undefined}
				class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors {data.status === st.id
					? 'bg-primary text-primary-foreground font-semibold shadow-sm'
					: 'bg-muted text-muted-foreground hover:bg-muted/80'}"
			>
				{st.label}
			</a>
		{/each}
	</div>

	<form method="GET" class="flex flex-wrap items-center gap-1.5 text-xs">
		{#each ['q', 'source', 'tier', 'status', 'limit', 'order', 'sort'] as key}
			{#if page.url.searchParams.get(key)}
				<input type="hidden" name={key} value={page.url.searchParams.get(key)} />
			{/if}
		{/each}
		<label class="flex items-center gap-1">Desde <input type="date" name="from" value={data.from} class="h-7 rounded-md border bg-background px-1.5" /></label>
		<label class="flex items-center gap-1">Hasta <input type="date" name="to" value={data.to} class="h-7 rounded-md border bg-background px-1.5" /></label>
		<Button type="submit" variant="secondary" size="sm" class="h-7">Filtrar</Button>
		{#if data.from || data.to}
			<Button variant="ghost" size="sm" class="h-7" href={clearDatesHref}>Limpiar fechas</Button>
		{/if}
	</form>
</div>

<SearchForm placeholder="Buscar por cliente o Nro..." total={data.total} noun="pedido" preserveParams={["source", "tier", "status", "from", "to", "limit"]} />

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head><SortHeader label="Nro" column="number" /></Table.Head>
				<Table.Head><SortHeader label="Caja / Origen" column="source" /></Table.Head>
				<Table.Head><SortHeader label="Lista" column="tier" /></Table.Head>
				<Table.Head><SortHeader label="Cliente" column="client" /></Table.Head>
				<Table.Head><SortHeader label="Fecha" defaultDesc /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Total ($)" column="total" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Estado" column="status" /></Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.orders as order}
				<Table.Row>
					<Table.Cell class="font-medium font-mono text-xs">#{order.orderNumber}</Table.Cell>
					<Table.Cell>
						{@const src = getOrderSource(order)}
						<span class="inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium {src.class}">
							{src.label}
						</span>
					</Table.Cell>
					<Table.Cell>
						{@const t = getOrderTier(order)}
						<span class="inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium {t.class}">
							{t.label}
						</span>
					</Table.Cell>
					<Table.Cell>
						{order.quoteName || order.client.businessName || order.client.name}
					</Table.Cell>
					<Table.Cell class="text-muted-foreground">{formatDateTime(order.createdAt)}</Table.Cell>
					<Table.Cell class="text-right font-bold">
						{formatMoney(order.total)}
					</Table.Cell>
					<Table.Cell class="text-right">
						{@const status = STATUS[order.status] ?? STATUS.PENDING}
						<Badge variant={status.variant} class={status.class}>{status.label}</Badge>
					</Table.Cell>
					<Table.Cell class="text-right">
						<Button variant="ghost" size="sm" href="/ventas/pedidos/{order.id}">
							Ver / Imprimir
						</Button>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={8} class="h-24 text-center">
						No se encontraron pedidos.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

<Pagination total={data.total} limit={data.limit} />
