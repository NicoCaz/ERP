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
	import PrinterIcon from "@lucide/svelte/icons/printer";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatDate, formatMoney } from "$lib/format-price";
	import { ROUTE_STATUS } from "../../route-status";

	let { data, form } = $props();
	const route = $derived(data.route);
	const status = $derived(ROUTE_STATUS[route.status] ?? ROUTE_STATUS.CANCELLED);

	type RouteOrder = (typeof data.route.orders)[number];
	const clientName = (o: RouteOrder) => o.client?.businessName || o.client?.name;
	const shortId = (o: RouteOrder) => o.id.split('-')[0].toUpperCase();
	const lp = $derived(listParams(page.url));
	const SORTS: Record<string, (o: RouteOrder) => unknown> = { client: clientName, number: shortId, total: (o) => o.total };
	const orders = $derived(sortRows((route.orders ?? []).filter((o) => matchesQuery(lp.q, clientName(o), shortId(o))), SORTS[lp.order], lp.sort));

	// Solo para el contador del botón: el form postea los checkbox `orderIds` nativos.
	let selectedOrderIds = $state<string[]>([]);

	const confirmation = new FormConfirmation();
</script>

<PageHeader
	title="Detalle Hoja de Ruta"
	description="Gestioná los pedidos y el estado del reparto."
	back="/logistica"
	class="mb-6 print:hidden"
>
	<div class="flex items-center space-x-3">
		<!-- Route Status Transition -->
		<form method="POST" action="?/updateStatus" use:enhance={confirmation.submit((fields) => fields.get('status') === 'COMPLETED' ? '¿Completar la hoja de ruta?' : fields.get('status') === 'CANCELLED' ? '¿Cancelar la hoja de ruta?' : '')} class="flex items-center space-x-2">
			<select
				name="status"
				aria-label="Estado de la ruta"
				class="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				value={route.status}
				disabled={route.status === 'COMPLETED' || route.status === 'CANCELLED'}
			>
				{#each Object.entries(ROUTE_STATUS) as [value, s] (value)}
					<option {value}>{s.label}</option>
				{/each}
			</select>
			<Button type="submit" disabled={confirmation.submitting || route.status === 'COMPLETED' || route.status === 'CANCELLED'}>Aplicar</Button>
		</form>

		<Button onclick={() => window.print()}>
			<PrinterIcon class="mr-2 h-4 w-4" />
			Imprimir Hoja
		</Button>
	</div>
</PageHeader>

{#if form?.error}
	<p class="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 print:hidden" role="alert">
		{form.error}
	</p>
{/if}

<div class="grid grid-cols-1 md:grid-cols-3 gap-6" id="printable-area">
	<!-- Route Info Card -->
	<div class="border rounded-lg bg-card text-card-foreground shadow-sm p-6 space-y-4 h-fit">
		<h3 class="font-bold text-lg border-b pb-2">Información del Reparto</h3>
		<div class="space-y-2 text-sm">
			<div>
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Repartidor</span>
				<span class="font-bold text-base">{route.driver.name}</span>
			</div>
			<div>
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Fecha de Despacho</span>
				<span class="font-semibold">{formatDate(route.date, 'UTC')}</span>
			</div>
			<div>
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Patente de Vehículo</span>
				<span class="font-mono text-base font-bold">{route.vehiclePlate || 'N/A'}</span>
			</div>
			<div>
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Estado de la Ruta</span>
				<div class="mt-1">
					<Badge variant={status.variant} class={status.class}>{status.label}</Badge>
				</div>
			</div>
			{#if route.notes}
				<div>
					<span class="text-muted-foreground block text-xs uppercase font-semibold">Notas / Indicaciones</span>
					<p class="text-sm mt-1 whitespace-pre-line text-muted-foreground">{route.notes}</p>
				</div>
			{/if}
		</div>
	</div>

	<!-- Assigned Orders List -->
	<div class="md:col-span-2 space-y-6">
		<div class="border rounded-lg bg-card text-card-foreground shadow-sm p-6 space-y-4">
			<h3 class="font-bold text-lg border-b pb-2">Pedidos Asignados</h3>
			{#if !route.orders || route.orders.length === 0}
				<p class="text-sm text-muted-foreground italic py-4 text-center">No hay pedidos asignados a esta hoja de ruta.</p>
			{:else}
				<div class="print:hidden">
					<SearchForm placeholder="Buscar por cliente o Nro..." total={orders.length} noun="pedido" />
				</div>
				<div class="border rounded-md overflow-hidden">
					<Table.Root class="tabular-nums">
						<Table.Header>
							<Table.Row class="bg-muted/50">
								<Table.Head><SortHeader label="Cliente" column="client" /></Table.Head>
								<Table.Head><SortHeader label="Nro Orden" column="number" /></Table.Head>
								<Table.Head class="text-right"><SortHeader label="Total ($)" column="total" /></Table.Head>
								<Table.Head class="text-right print:hidden">Acciones</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each orders as order (order.id)}
								<Table.Row>
									<Table.Cell class="font-bold">
										{order.client?.businessName || order.client?.name || 'Cliente'}
									</Table.Cell>
									<Table.Cell class="font-mono text-xs">
										{order.id.split('-')[0].toUpperCase()}
									</Table.Cell>
									<Table.Cell class="text-right font-semibold">
										{formatMoney(order.total)}
									</Table.Cell>
									<Table.Cell class="text-right print:hidden">
										{#if route.status !== 'COMPLETED' && route.status !== 'CANCELLED'}
											<form method="POST" action="?/removeOrder" use:enhance={confirmation.submit(() => `¿Quitar el pedido ${order.id.split('-')[0].toUpperCase()} de la hoja de ruta?`)} class="inline">
												<input type="hidden" name="orderId" value={order.id} />
												<Button type="submit" disabled={confirmation.submitting} variant="ghost" size="sm" class="text-destructive hover:bg-destructive/10">
													Quitar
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
		{#if route.status !== 'COMPLETED' && route.status !== 'CANCELLED' && data.eligibleOrders.length > 0}
			<div class="border rounded-lg bg-card text-card-foreground shadow-sm p-6 space-y-4 print:hidden">
				<h3 class="font-bold text-lg border-b pb-2">Asignar Nuevos Pedidos</h3>
				<form method="POST" action="?/assignOrders" class="space-y-4">
					<div class="border rounded-md divide-y max-h-60 overflow-y-auto">
						{#each data.eligibleOrders as order}
							<label class="flex items-center space-x-3 p-3 hover:bg-muted/50 cursor-pointer text-sm">
								<input
									type="checkbox"
									name="orderIds"
									value={order.id}
									bind:group={selectedOrderIds}
									class="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4"
								/>
								<div class="flex-1">
									<p class="font-bold">{order.client.businessName || order.client.name}</p>
									<p class="text-xs text-muted-foreground font-mono">Orden: {order.id.split('-')[0].toUpperCase()} — Total: {formatMoney(order.total)}</p>
								</div>
							</label>
						{/each}
					</div>

					<Button type="submit" disabled={selectedOrderIds.length === 0}>
						Asignar Pedidos Seleccionados ({selectedOrderIds.length})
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
