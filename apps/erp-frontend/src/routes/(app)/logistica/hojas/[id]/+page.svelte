<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PrinterIcon from "@lucide/svelte/icons/printer";

	let { data } = $props();
	const route = $derived(data.route);

	let selectedOrderIds = $state<string[]>([]);

	function formatDate(iso: string) {
		// timeZone: 'UTC' — the date is a date-only value (no time-of-day meaning);
		// formatting in the viewer's local zone can shift it a day either way.
		return new Date(iso).toLocaleDateString('es-AR', {
			day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'
		});
	}

	function handlePrint() {
		window.print();
	}

	function toggleOrderSelection(orderId: string) {
		if (selectedOrderIds.includes(orderId)) {
			selectedOrderIds = selectedOrderIds.filter(id => id !== orderId);
		} else {
			selectedOrderIds = [...selectedOrderIds, orderId];
		}
	}
</script>

<div class="flex items-center justify-between space-y-2 mb-6 print:hidden">
	<div class="flex items-center space-x-4">
		<Button variant="outline" size="icon" href="/logistica">
			<ChevronLeftIcon class="h-4 w-4" />
		</Button>
		<div>
			<h2 class="text-3xl font-bold tracking-tight">Detalle Hoja de Ruta</h2>
			<p class="text-muted-foreground">Gestioná los pedidos y el estado del reparto.</p>
		</div>
	</div>
	
	<div class="flex items-center space-x-3">
		<!-- Route Status Transition -->
		<form method="POST" action="?/updateStatus" class="flex items-center space-x-2">
			<select 
				name="status"
				class="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				value={route.status}
				onchange={(e) => e.currentTarget.form?.submit()}
			>
				<option value="PENDING">Pendiente</option>
				<option value="IN_PROGRESS">En Reparto</option>
				<option value="COMPLETED">Completado</option>
				<option value="CANCELLED">Cancelado</option>
			</select>
		</form>

		<Button onclick={handlePrint}>
			<PrinterIcon class="mr-2 h-4 w-4" />
			Imprimir Hoja
		</Button>
	</div>
</div>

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
				<span class="font-semibold">{formatDate(route.date)}</span>
			</div>
			<div>
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Patente de Vehículo</span>
				<span class="font-mono text-base font-bold">{route.vehiclePlate || 'N/A'}</span>
			</div>
			<div>
				<span class="text-muted-foreground block text-xs uppercase font-semibold">Estado de la Ruta</span>
				<div class="mt-1">
					{#if route.status === 'PENDING'}
						<Badge variant="secondary">Pendiente</Badge>
					{:else if route.status === 'IN_PROGRESS'}
						<Badge variant="default" class="bg-blue-600 hover:bg-blue-700">En Reparto</Badge>
					{:else if route.status === 'COMPLETED'}
						<Badge variant="default" class="bg-green-600 hover:bg-green-700">Completado</Badge>
					{:else}
						<Badge variant="destructive">Cancelado</Badge>
					{/if}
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
				<div class="border rounded-md overflow-hidden">
					<Table.Root>
						<Table.Header>
							<Table.Row class="bg-muted/50">
								<Table.Head>Cliente</Table.Head>
								<Table.Head>Nro Orden</Table.Head>
								<Table.Head class="text-right">Total ($)</Table.Head>
								<Table.Head class="text-right print:hidden">Acciones</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each route.orders as order}
								<Table.Row>
									<Table.Cell class="font-bold">
										{order.client?.businessName || order.client?.name || 'Cliente'}
									</Table.Cell>
									<Table.Cell class="font-mono text-xs">
										{order.id.split('-')[0].toUpperCase()}
									</Table.Cell>
									<Table.Cell class="text-right font-semibold">
										${Number(order.total).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
									</Table.Cell>
									<Table.Cell class="text-right print:hidden">
										{#if route.status !== 'COMPLETED' && route.status !== 'CANCELLED'}
											<form method="POST" action="?/removeOrder" class="inline">
												<input type="hidden" name="orderId" value={order.id} />
												<Button type="submit" variant="ghost" size="sm" class="text-destructive hover:bg-destructive/10">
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
					<input type="hidden" name="orderIds" value={JSON.stringify(selectedOrderIds)} />

					<div class="border rounded-md divide-y max-h-60 overflow-y-auto">
						{#each data.eligibleOrders as order}
							<label class="flex items-center space-x-3 p-3 hover:bg-muted/50 cursor-pointer text-sm">
								<input
									type="checkbox"
									checked={selectedOrderIds.includes(order.id)}
									onchange={() => toggleOrderSelection(order.id)}
									class="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4"
								/>
								<div class="flex-1">
									<p class="font-bold">{order.client.businessName || order.client.name}</p>
									<p class="text-xs text-muted-foreground font-mono">Orden: {order.id.split('-')[0].toUpperCase()} — Total: ${Number(order.total).toLocaleString('es-AR')}</p>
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
		:global(aside), :global([data-sidebar]), :global(.print\:hidden) {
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
