<script lang="ts">
	import { formatMoney, formatDate } from '$lib/format-price';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import { page } from '$app/state';
	import SearchForm from '$lib/components/search-form.svelte';
	import SortHeader from '$lib/components/sort-header.svelte';
	import { listParams } from '$lib/list-params';
	import { matchesQuery, sortRows } from '$lib/table-sort';
	let { data } = $props();
	type PendingOrder = (typeof data.pendingOrders)[number];
	const statusLabel = (o: PendingOrder) => (o.status === 'CONFIRMED' ? 'Confirmado' : 'Borrador');
	const SORTS: Record<string, (o: PendingOrder) => unknown> = {
		number: (o) => o.orderNumber,
		status: statusLabel,
		date: (o) => o.createdAt,
		total: (o) => o.total
	};
	const lp = $derived(listParams(page.url));
	const pendingOrders = $derived(sortRows(
		data.pendingOrders.filter((o) => matchesQuery(lp.q, o.orderNumber, o.client.businessName, o.client.name, statusLabel(o))),
		SORTS[lp.order], lp.sort
	));
	const cards = $derived([
		{ label: 'Ventas de hoy', value: formatMoney(data.todaySalesTotal), detail: 'Sin pedidos cancelados' },
		{ label: 'Cobrado real', value: formatMoney(data.todayPaymentsTotal), detail: 'Pagos de ventas de hoy, sin fiado' },
		{ label: 'Fiado hoy', value: formatMoney(data.todayAccountTotal), detail: 'Ventas a cuenta corriente' },
		{ label: 'Pedidos activos', value: data.activeOrdersCount, detail: 'Borradores y confirmados de todas las fechas' }
	]);
	const dateTime = (value: Date | string) => new Date(value).toLocaleString('es-AR', {
		timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit',
		hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
	});
</script>

<div class="space-y-6">
	<header class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">Hoy</h1>
			<p class="text-sm text-muted-foreground">{formatDate(data.date, 'UTC')} · Día comercial de Argentina</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" href="/caja">Ir a Punto de Venta</Button>
			{#if data.user?.role !== 'ADMIN'}<Button href="/ventas/pedidos/nuevo">Nuevo Pedido</Button>{/if}
		</div>
	</header>
	<div class="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2 xl:grid-cols-4">
		{#each cards as card (card.label)}
			<div class="bg-card p-5">
				<p class="text-sm font-medium text-muted-foreground">{card.label}</p>
				<p class="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{card.value}</p>
				<p class="mt-2 text-xs text-muted-foreground">{card.detail}</p>
			</div>
		{/each}
	</div>
	<div class="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
		<section class="min-w-0 overflow-hidden rounded-lg border bg-card">
			<div class="flex flex-wrap items-center justify-between gap-2 border-b p-4">
				<div><h2 class="font-semibold">Pedidos por resolver</h2><p class="text-xs text-muted-foreground">Pendientes más antiguos primero · {data.activeOrdersCount} activos</p></div>
				<Button variant="ghost" size="sm" href="/ventas/pedidos">Ver pedidos</Button>
			</div>
			<div class="px-4"><SearchForm placeholder="Buscar por cliente o Nro..." total={pendingOrders.length} noun="pedido" /></div>
			<Table.Root>
				<Table.Header><Table.Row>
					<Table.Head><SortHeader label="Pedido / Cliente" column="number" /></Table.Head><Table.Head><SortHeader label="Estado" column="status" /></Table.Head><Table.Head><SortHeader label="Fecha" column="date" /></Table.Head><Table.Head class="text-right"><SortHeader label="Total" column="total" /></Table.Head>
				</Table.Row></Table.Header>
				<Table.Body>
					{#each pendingOrders as order (order.id)}
						<Table.Row>
							<Table.Cell><a href="/ventas/pedidos/{order.id}" class="font-medium underline-offset-4 hover:underline">#{order.orderNumber} · {order.client.businessName || order.client.name}</a></Table.Cell>
							<Table.Cell><Badge variant={order.status === 'CONFIRMED' ? 'default' : 'secondary'}>{statusLabel(order)}</Badge></Table.Cell>
							<Table.Cell class="whitespace-nowrap text-muted-foreground">{dateTime(order.createdAt)}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{formatMoney(order.total)}</Table.Cell>
						</Table.Row>
					{:else}
						<Table.Row><Table.Cell colspan={4} class="h-28 text-center text-muted-foreground">No hay pedidos pendientes por resolver.</Table.Cell></Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</section>
		<div class="space-y-6">
			<section class="rounded-lg border bg-card p-4">
				<div class="flex items-center justify-between gap-2"><h2 class="font-semibold">Estado de cajas</h2><Badge variant="secondary">{data.openSessions.length} abiertas</Badge></div>
				<ul class="mt-3 divide-y">
					{#each data.openSessions as session (session.id)}
						<li class="flex items-center justify-between gap-3 py-3 text-sm"><span>{session.channel === 'LOCAL' ? `Caja ${session.cajaNumber}` : 'Caja Distribuidora'}</span><span class="text-xs text-muted-foreground">Desde {dateTime(session.openedAt)}</span></li>
					{:else}<li class="py-4 text-sm text-muted-foreground">No hay cajas abiertas.</li>{/each}
				</ul>
				<Button variant="outline" class="mt-2 w-full" href="/ventas/resumen">Resumen de Cajas</Button>
			</section>
			<section class="rounded-lg border bg-card p-4">
				<h2 class="font-semibold">Stock crítico</h2>
				<p class="mt-2 text-2xl font-semibold tabular-nums">{data.criticalStockCount} <span class="text-sm font-normal text-muted-foreground">productos</span></p>
				<p class="mt-1 text-xs text-muted-foreground">En el mínimo o sin stock.</p>
				<Button variant="outline" class="mt-4 w-full" href="/inventario?order=status">Revisar inventario</Button>
				{#if data.uncountedStockCount > 0}
					<p class="mt-4 text-sm">Hay <strong class="tabular-nums">{data.uncountedStockCount}</strong> productos con stock sin cargar.</p>
					<Button class="mt-2 w-full" href="/inventario/conteo">Contar stock</Button>
				{/if}
			</section>
		</div>
	</div>
</div>
