<script lang="ts">
	import ConfirmDialog, { FormConfirmation } from "$lib/components/confirm-dialog.svelte";
	import { enhance } from "$app/forms";
	import { page } from "$app/state";
	import SearchForm from "$lib/components/search-form.svelte";
	import SortHeader from "$lib/components/sort-header.svelte";
	import { listParams } from "$lib/list-params";
	import { matchesQuery, sortRows } from "$lib/table-sort";
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PrinterIcon from "@lucide/svelte/icons/printer";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatDate, formatMoney } from "$lib/format-price";
	import { PAYMENT_LABELS } from "$lib/labels";
	import { isWalkIn, mapsUrl, paymentTotals, vehicleLoad } from "$lib/delivery";
	import { ROUTE_STATUS } from "../../route-status";
	import OrderPicker from "../../order-picker.svelte";

	let { data, form } = $props();
	const route = $derived(data.route);
	const status = $derived(ROUTE_STATUS[route.status] ?? ROUTE_STATUS.CANCELLED);

	type RouteOrder = (typeof data.route.orders)[number];
	const clientName = (o: RouteOrder) => o.quoteName || o.client?.businessName || o.client?.name;
	const isOpen = $derived(route.status === 'PENDING' || route.status === 'IN_PROGRESS');
	const pending = $derived(route.orders.filter((o) => o.status !== 'DELIVERED').length);
	const load = $derived(vehicleLoad(route.orders));
	const totals = $derived(paymentTotals(route.orders));
	const lp = $derived(listParams(page.url));
	const SORTS: Record<string, (o: RouteOrder) => unknown> = { client: clientName, number: (o) => o.orderNumber, total: (o) => o.total };
	const orders = $derived(sortRows((route.orders ?? []).filter((o) => matchesQuery(lp.q, clientName(o), `#${o.orderNumber}`, o.client?.address)), SORTS[lp.order], lp.sort));

	let selectedOrderIds = $state<string[]>([]);

	const confirmation = new FormConfirmation();
</script>

<PageHeader
	title="Hoja de ruta"
	description="{route.driver.name} · {formatDate(route.date, 'UTC')}"
	back="/logistica"
	class="mb-6 print:hidden"
>
	<div class="flex flex-wrap items-center gap-2">
		{#if isOpen}
			{#if route.status === 'PENDING'}
				{@render statusButton('IN_PROGRESS', 'Salió a repartir', 'default')}
			{/if}
			{#if route.orders.length}
				{@render statusButton('COMPLETED', 'Se entregó todo', route.status === 'PENDING' ? 'outline' : 'default')}
			{/if}
			{@render statusButton('CANCELLED', 'Cancelar reparto', 'outline')}
		{/if}
		<Button variant="outline" onclick={() => window.print()}>
			<PrinterIcon class="mr-2 h-4 w-4" />
			Imprimir
		</Button>
	</div>
</PageHeader>

{#snippet statusButton(value: string, label: string, variant: 'default' | 'outline')}
	<form
		method="POST"
		action="?/updateStatus"
		use:enhance={confirmation.submit(
			value === 'COMPLETED'
				? () => `${pending === 1 ? '¿Se entregó el pedido?' : `¿Se entregaron los ${pending} pedidos?`} No se puede volver atrás. Si alguno no se entregó, cancelá y tocá "${route.status === 'PENDING' ? 'Sacar' : 'No se entregó'}" en ese pedido.`
				: value === 'CANCELLED'
					? '¿Cancelar el reparto? Los pedidos sin entregar vuelven a la lista para entregar.'
					: ''
		)}
	>
		<input type="hidden" name="status" {value} />
		<Button type="submit" {variant} disabled={confirmation.submitting}>{label}</Button>
	</form>
{/snippet}

{#if form?.error}
	<p class="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 print:hidden" role="alert">
		{form.error}
	</p>
{/if}

<div class="grid grid-cols-1 md:grid-cols-3 gap-6" id="printable-area">
	<!-- Route Info Card -->
	<div class="border rounded-lg bg-card text-card-foreground shadow-sm p-6 space-y-4 h-fit">
		<h3 class="font-bold text-lg border-b pb-2">Reparto</h3>
		<div class="space-y-2 text-sm">
			<div>
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Repartidor</span>
				<span class="font-bold text-base">{route.driver.name}</span>
			</div>
			<div>
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Día</span>
				<span class="font-semibold">{formatDate(route.date, 'UTC')}</span>
			</div>
			{#if route.vehiclePlate}
				<div>
					<span class="text-muted-foreground block text-xs uppercase font-semibold">Patente</span>
					<span class="font-mono text-base font-bold">{route.vehiclePlate}</span>
				</div>
			{/if}
			<div class="print:hidden">
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Estado</span>
				<div class="mt-1">
					<Badge variant={status.variant} class={status.class}>{status.label}</Badge>
				</div>
			</div>
			{#if route.notes}
				<div>
					<span class="text-muted-foreground block text-xs uppercase font-semibold">Indicaciones</span>
					<p class="text-sm mt-1 whitespace-pre-line text-muted-foreground">{route.notes}</p>
				</div>
			{/if}
			{#if totals.length}
				<div>
					<span class="text-muted-foreground block text-xs uppercase font-semibold">Total por forma de pago</span>
					{#each totals as { method, amount } (method)}
						<p class="flex justify-between gap-3 tabular-nums"><span>{PAYMENT_LABELS[method] ?? method}</span><strong>{formatMoney(amount)}</strong></p>
					{/each}
				</div>
			{/if}
			{#if load.length}
				<div>
					<span class="text-muted-foreground block text-xs uppercase font-semibold">Para cargar en el vehículo</span>
					{#each load as line (line.productId)}
						<p class="flex justify-between gap-3 tabular-nums"><span>{line.name}</span><strong>{line.quantity}</strong></p>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- Assigned Orders List -->
	<div class="md:col-span-2 space-y-6">
		<div class="border rounded-lg bg-card text-card-foreground shadow-sm p-6 space-y-4">
			<h3 class="font-bold text-lg border-b pb-2">Pedidos ({route.orders.length})</h3>
			{#if !route.orders || route.orders.length === 0}
				<p class="text-sm text-muted-foreground italic py-4 text-center">Este reparto no tiene pedidos.</p>
			{:else}
				<div class="print:hidden">
					<SearchForm placeholder="Buscar por cliente o Nro..." total={orders.length} noun="pedido" />
				</div>
				<div class="border rounded-md overflow-hidden">
					<Table.Root class="tabular-nums">
						<Table.Header>
							<Table.Row class="bg-muted/50">
								<Table.Head><div class="flex gap-3"><SortHeader label="Cliente" column="client" /><SortHeader label="Nro" column="number" /></div></Table.Head>
								<Table.Head class="text-right"><SortHeader label="Total" column="total" /></Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each orders as order (order.id)}
								<Table.Row class="break-inside-avoid">
									<Table.Cell class="space-y-1 whitespace-normal align-top">
										<p><a href="/ventas/pedidos/{order.id}" class="font-bold hover:underline">{clientName(order)}</a> <span class="text-xs text-muted-foreground">#{order.orderNumber}</span></p>
										{#if order.client.address}
											<p><a href={mapsUrl(order.client.address)} target="_blank" rel="noopener noreferrer" class="underline">{order.client.address}</a></p>
										{/if}
										{#if order.client.phone}
											<p><a href="tel:{order.client.phone.replace(/[^+\d]/g, '')}" class="underline">{order.client.phone}</a></p>
										{/if}
										{#if !isWalkIn(order) && (!order.client.address || !order.client.phone)}
											{@const missing = order.client.address ? 'el teléfono' : order.client.phone ? 'la dirección' : 'la dirección y el teléfono'}
											<details class="text-sm print:hidden">
												<summary class="cursor-pointer text-amber-700">Falta {missing}. Cargar</summary>
												<form method="POST" action="?/saveContact" use:enhance={confirmation.submit('')} class="mt-2 flex flex-wrap gap-2">
													<input type="hidden" name="clientId" value={order.clientId} />
													{#if !order.client.address}<Input name="address" placeholder="Calle y número" aria-label="Dirección de {clientName(order)}" class="max-w-60" />{/if}
													{#if !order.client.phone}<Input name="phone" type="tel" placeholder="Teléfono" aria-label="Teléfono de {clientName(order)}" class="max-w-40" />{/if}
													<Button type="submit" size="sm" disabled={confirmation.submitting}>Guardar</Button>
												</form>
											</details>
										{/if}
										{#if order.notes}<p class="whitespace-pre-line text-sm italic">{order.notes}</p>{/if}
										<ul class="text-sm text-muted-foreground print:text-black">
											{#each order.items as item (item.id)}
												<li>{item.quantity} × {item.product?.name ?? item.description}</li>
											{/each}
										</ul>
									</Table.Cell>
									<Table.Cell class="space-y-1 text-right align-top">
										<p class="font-semibold">{formatMoney(order.total)}</p>
										{#each order.payments as payment (payment.id)}
											<p class="text-xs text-muted-foreground print:text-black">
												{PAYMENT_LABELS[payment.method] ?? payment.method}{#if order.payments.length > 1}{' '}{formatMoney(payment.amount)}{/if}
											</p>
										{/each}
										{#if order.status === 'DELIVERED'}
											<Badge variant="secondary">Entregado</Badge>
										{:else if isOpen}
											<form method="POST" action="?/removeOrder" use:enhance={confirmation.submit(`¿Sacar el pedido #${order.orderNumber} del reparto? Vuelve a la lista para entregar.`)} class="print:hidden">
												<input type="hidden" name="orderId" value={order.id} />
												<Button type="submit" disabled={confirmation.submitting} variant="ghost" size="sm" class="-mr-3 text-destructive hover:bg-destructive/10">
													{route.status === 'PENDING' ? 'Sacar' : 'No se entregó'}
												</Button>
											</form>
										{/if}
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			{/if}
		</div>

		<!-- Assign New Orders Panel -->
		{#if isOpen && data.eligibleOrders.length > 0}
			<div class="border rounded-lg bg-card text-card-foreground shadow-sm p-6 space-y-4 print:hidden">
				<h3 class="font-bold text-lg border-b pb-2">Sumar pedidos a este reparto</h3>
				<form method="POST" action="?/assignOrders" use:enhance={() => async ({ update }) => { await update(); selectedOrderIds = []; }} class="space-y-4">
					<OrderPicker orders={data.eligibleOrders} bind:selected={selectedOrderIds} />

					<Button type="submit" disabled={selectedOrderIds.length === 0}>
						Sumar ({selectedOrderIds.length})
					</Button>
				</form>
			</div>
		{/if}
	</div>
</div>

<style>
	@media print {
		/* Ocultar barra lateral y componentes no imprimibles */
		:global(aside), :global([data-sidebar]) {
			display: none !important;
		}
		
		/* Ajustar contenedor principal de impresión */
		:global(body), :global(html) {
			background: white !important;
			color: black !important;
			padding: 0 !important;
			margin: 0 !important;
		}

		#printable-area {
			display: block !important;
			width: 100% !important;
			border: none !important;
			box-shadow: none !important;
		}
	}
</style>

<ConfirmDialog
	open={!!confirmation.description}
	title="Confirmar acción"
	description={confirmation.description}
	onconfirm={() => confirmation.answer(true)}
	oncancel={() => confirmation.answer(false)}
/>
