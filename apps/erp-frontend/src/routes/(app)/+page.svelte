<script lang="ts">
	import { formatMoney, formatDate } from '$lib/format-price';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import StoreIcon from '@lucide/svelte/icons/store';
	import ShoppingCartIcon from '@lucide/svelte/icons/shopping-cart';
	import PackagePlusIcon from '@lucide/svelte/icons/package-plus';
	import ClipboardListIcon from '@lucide/svelte/icons/clipboard-list';
	import BookUserIcon from '@lucide/svelte/icons/book-user';
	import { page } from '$app/state';
	import SearchForm from '$lib/components/search-form.svelte';
	import SortHeader from '$lib/components/sort-header.svelte';
	import { listParams } from '$lib/list-params';
	import { matchesQuery, sortRows } from '$lib/table-sort';
	let { data } = $props();
	type PendingOrder = (typeof data.pendingOrders)[number];
	const statusLabel = (o: PendingOrder) =>
		o.status === 'QUOTE' ? 'Presupuesto' : o.status === 'CONFIRMED' ? 'Para entregar' : 'Falta confirmar';
	const SORTS: Record<string, (o: PendingOrder) => unknown> = {
		number: (o) => o.orderNumber,
		status: statusLabel,
		date: (o) => o.createdAt,
		total: (o) => o.total
	};
	const lp = $derived(listParams(page.url));
	const pendingOrders = $derived(sortRows(
		data.pendingOrders.filter((o) => matchesQuery(lp.q, o.orderNumber, o.quoteName, o.client.businessName, o.client.name, statusLabel(o))),
		SORTS[lp.order], lp.sort
	));
	const weekday = $derived(new Date(data.date).toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'UTC' }));
	const actions = $derived([
		{ label: 'Vender', href: '/caja', icon: StoreIcon },
		...(data.user?.role === 'ADMIN' ? [] : [{ label: 'Nuevo pedido', href: '/ventas/pedidos/nuevo', icon: ShoppingCartIcon }]),
		{ label: 'Cargar compra', href: '/inventario/compras/nuevo', icon: PackagePlusIcon },
		{ label: 'Contar stock', href: '/inventario/conteo', icon: ClipboardListIcon },
		{ label: 'Deudores', href: '/deudores', icon: BookUserIcon }
	]);
	const cards = $derived([
		{ label: 'Ventas de hoy', value: formatMoney(data.todaySalesTotal), detail: `El ${weekday} pasado a esta hora: ${formatMoney(data.lastWeekSalesTotal)}`, href: '/ventas/resumen' },
		{ label: 'Cobrado hoy', value: formatMoney(data.todayPaymentsTotal), detail: 'De las ventas de hoy, sin lo fiado', href: '/ventas/resumen' },
		{
			label: 'Fiado hoy',
			value: formatMoney(data.todayAccountTotal),
			detail: data.owingCount > 0
				? `En total te deben ${formatMoney(data.owedTotal)} (${data.owingCount} ${data.owingCount === 1 ? 'cliente' : 'clientes'})`
				: 'Nadie te debe',
			href: '/deudores'
		},
		{
			label: 'Pedidos por resolver',
			value: data.pendingOrders.length,
			detail: data.quotesCount > 0
				? `${data.quotesCount} ${data.quotesCount === 1 ? 'presupuesto' : 'presupuestos'} por ${formatMoney(data.quotesTotal)}`
				: 'Para confirmar o entregar',
			href: '#pedidos'
		}
	]);
	const dateTime = (value: Date | string) => new Date(value).toLocaleString('es-AR', {
		timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit',
		hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
	});
</script>

<div class="space-y-6">
	<header>
		<h1 class="text-2xl font-semibold tracking-tight">Hoy</h1>
		<p class="text-sm text-muted-foreground first-letter:uppercase">{weekday} {formatDate(data.date, 'UTC')}</p>
	</header>
	<nav aria-label="Accesos rápidos" class="grid grid-cols-2 gap-2 sm:grid-cols-5">
		{#each actions as { label, href, icon: Icon }, i (href)}
			<Button variant={i === 0 ? 'default' : 'outline'} class="h-12 justify-start gap-3 px-4 {i === 0 && actions.length % 2 ? 'max-sm:col-span-2' : ''}" {href}><Icon class="size-5" />{label}</Button>
		{/each}
	</nav>
	<div class="grid gap-px overflow-hidden rounded-lg border bg-border grid-cols-2 xl:grid-cols-4">
		{#each cards as card (card.label)}
			<a href={card.href} class="block bg-card p-4 transition-colors hover:bg-accent focus-visible:bg-accent sm:p-5">
				<p class="text-sm font-medium text-muted-foreground">{card.label}</p>
				<p class="mt-1 text-xl font-semibold tracking-tight tabular-nums sm:mt-2 sm:text-2xl">{card.value}</p>
				<p class="mt-1 text-xs text-muted-foreground sm:mt-2">{card.detail}</p>
			</a>
		{/each}
	</div>
	<div class="grid items-start gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
		<section id="pedidos" class="min-w-0 scroll-mt-16 overflow-hidden rounded-lg border bg-card">
			<div class="flex flex-wrap items-center justify-between gap-2 border-b p-4">
				<div><h2 class="font-semibold">Pedidos por resolver</h2><p class="text-xs text-muted-foreground">Para entregar o confirmar, los más viejos primero</p></div>
				<Button variant="ghost" size="sm" href="/ventas/pedidos">Ver pedidos</Button>
			</div>
			<div class="px-4"><SearchForm placeholder="Buscar por cliente o Nro..." total={pendingOrders.length} noun="pedido" /></div>
			<Table.Root>
				<Table.Header><Table.Row>
					<Table.Head><SortHeader label="Pedido / Cliente" column="number" /></Table.Head><Table.Head><SortHeader label="Estado" column="status" /></Table.Head><Table.Head class="max-sm:hidden"><SortHeader label="Fecha" column="date" /></Table.Head><Table.Head class="text-right"><SortHeader label="Total" column="total" /></Table.Head>
				</Table.Row></Table.Header>
				<Table.Body>
					{#each pendingOrders as order (order.id)}
						<Table.Row>
							<Table.Cell class="max-sm:whitespace-normal"><a href="/ventas/pedidos/{order.id}" class="font-medium underline-offset-4 hover:underline">#{order.orderNumber} · {order.quoteName || order.client.businessName || order.client.name}</a></Table.Cell>
							<Table.Cell><Badge variant={order.status === 'QUOTE' ? 'secondary' : 'default'}>{statusLabel(order)}</Badge></Table.Cell>
							<Table.Cell class="whitespace-nowrap text-muted-foreground max-sm:hidden">{dateTime(order.createdAt)}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{formatMoney(order.total)}</Table.Cell>
						</Table.Row>
					{:else}
						<Table.Row><Table.Cell colspan={4} class="h-28 text-center text-muted-foreground">{lp.q ? 'Ningún pedido coincide con la búsqueda.' : 'No hay pedidos para entregar ni confirmar.'}</Table.Cell></Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</section>
		<div class="space-y-6">
			<section class="rounded-lg border bg-card p-4">
				<div class="flex items-center justify-between gap-2"><h2 class="font-semibold">Cajas abiertas</h2><Badge variant="secondary">{data.openSessions.length}</Badge></div>
				<ul class="mt-3 divide-y">
					{#each data.openSessions as session (session.id)}
						<li class="py-3 text-sm">
							<div class="flex items-center justify-between gap-3"><span>{session.channel === 'LOCAL' ? `Caja ${session.cajaNumber}` : 'Caja Distribuidora'}</span><span class="text-xs text-muted-foreground">Desde {dateTime(session.openedAt)}</span></div>
							{#if session.leftOpen}<p class="mt-1 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">Lleva más de un día y medio abierta. Fijate si faltó cerrarla.</p>{/if}
						</li>
					{:else}<li class="py-4 text-sm text-muted-foreground">No hay cajas abiertas.</li>{/each}
				</ul>
				<Button variant="outline" class="mt-2 w-full" href="/ventas/resumen">Ver cierre diario</Button>
			</section>
			<section class="rounded-lg border bg-card p-4">
				<div class="flex items-center justify-between gap-2"><h2 class="font-semibold">Se están acabando</h2><Badge variant="secondary">{data.runningOutCount}</Badge></div>
				<p class="text-xs text-muted-foreground">Alcanzan para 3 días o menos, según lo que vendés.</p>
				<ul class="mt-3 divide-y">
					{#each data.runningOut as product (product.id)}
						<li class="flex items-center justify-between gap-3 py-2 text-sm"><span class="min-w-0 truncate">{product.name}</span><span class="shrink-0 text-xs text-muted-foreground tabular-nums">{product.stock > 0 ? `${product.stock === 1 ? 'Queda' : 'Quedan'} ${product.stock}` : 'No queda'}</span></li>
					{:else}<li class="py-3 text-sm text-muted-foreground">Nada urgente entre los productos contados.</li>{/each}
				</ul>
				<Button variant="outline" class="mt-2 w-full" href="/inventario/reposicion">Armar compra</Button>
				{#if data.uncountedCount > 0}
					<p class="mt-4 text-sm">Falta contar <strong class="tabular-nums">{data.uncountedCount}</strong> {data.uncountedCount === 1 ? 'producto que vendés' : 'productos que vendés'}. Sin eso no podemos avisarte cuando se acaban.</p>
					<Button class="mt-2 w-full" href="/inventario/conteo">Contar stock</Button>
				{/if}
			</section>
		</div>
	</div>
</div>
