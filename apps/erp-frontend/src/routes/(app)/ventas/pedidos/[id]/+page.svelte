<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PrinterIcon from "@lucide/svelte/icons/printer";

	let { data } = $props();
	const order = $derived(data.order);
	const paymentsToDisplay = $derived(order.payments?.filter((p: any) => p.method !== 'ACCOUNT') || []);

	function formatDate(iso: string) {
		return new Date(iso).toLocaleDateString('es-AR', {
			day: '2-digit', month: '2-digit', year: 'numeric',
			hour: '2-digit', minute: '2-digit'
		});
	}

	function handlePrint() {
		window.print();
	}
</script>

<div class="flex items-center justify-between space-y-2 mb-6 print:hidden">
	<div class="flex items-center space-x-4">
		<Button variant="outline" size="icon" href="/ventas/pedidos">
			<ChevronLeftIcon class="h-4 w-4" />
		</Button>
		<div>
			<h2 class="text-3xl font-bold tracking-tight">Detalle de Pedido</h2>
			<p class="text-muted-foreground">Consulta los detalles e imprime la factura del pedido.</p>
		</div>
	</div>
	<div class="flex items-center space-x-3">
		<form method="POST" action="?/updateStatus" class="flex items-center space-x-2">
			<select 
				name="status"
				class="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				value={order.status}
				onchange={(e) => e.currentTarget.form?.submit()}
			>
				<option value="PENDING">Borrador</option>
				<option value="CONFIRMED">Confirmado</option>
				<option value="DELIVERED">Entregado</option>
				<option value="CANCELLED">Cancelado</option>
			</select>
		</form>

		<Button onclick={handlePrint}>
			<PrinterIcon class="mr-2 h-4 w-4" />
			Imprimir / PDF
		</Button>
	</div>
</div>

<div class="max-w-3xl mx-auto" id="printable-invoice">
	<div class="border rounded-lg bg-card text-card-foreground shadow-sm p-8 space-y-6 bg-white text-black">
		<!-- Invoice Header -->
		<div class="flex justify-between items-start border-b pb-6">
			<div>
				<h1 class="text-2xl font-bold tracking-tight text-primary">Sede de Bebidas OS</h1>
				<p class="text-sm text-muted-foreground mt-1">Distribución Mayorista B2B</p>
			</div>
			<div class="text-right">
				<h2 class="text-xl font-mono font-bold">REMITO / FACTURA</h2>
				<p class="text-sm text-muted-foreground font-mono mt-1">Nro: {order.id.split('-')[0].toUpperCase()}</p>
				<p class="text-sm text-muted-foreground mt-1">Fecha: {formatDate(order.createdAt)}</p>
			</div>
		</div>

		<!-- Client Info -->
		<div class="grid grid-cols-2 gap-4 pb-4 border-b">
			<div>
				<h3 class="font-semibold text-muted-foreground text-sm uppercase">Datos del Cliente</h3>
				<p class="text-lg font-bold mt-1">{order.client.businessName || order.client.name}</p>
				{#if order.client.businessName}
					<p class="text-sm text-muted-foreground mt-1">Contacto: {order.client.name}</p>
				{/if}
				{#if order.client.cuit}
					<p class="text-sm text-muted-foreground font-mono mt-1">CUIT: {order.client.cuit}</p>
				{/if}
			</div>
			<div class="text-right">
				<h3 class="font-semibold text-muted-foreground text-sm uppercase">Estado del Pedido</h3>
				<div class="mt-2">
					{#if order.status === 'CONFIRMED'}
						<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-200">
							Confirmado
						</span>
					{:else if order.status === 'DELIVERED'}
						<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800 border border-green-200">
							Entregado
						</span>
					{:else if order.status === 'CANCELLED'}
						<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-800 border border-red-200">
							Cancelado
						</span>
					{:else}
						<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-gray-100 text-gray-800 border border-gray-200">
							Borrador
						</span>
					{/if}
				</div>
			</div>
		</div>

		<!-- Items Table -->
		<div class="space-y-4">
			<h3 class="font-semibold text-muted-foreground text-sm uppercase">Detalle de Productos</h3>
			<div class="border rounded-md overflow-hidden">
				<Table.Root>
					<Table.Header>
						<Table.Row class="bg-muted/50">
							<Table.Head class="w-[15%]">SKU</Table.Head>
							<Table.Head class="w-[50%]">Producto</Table.Head>
							<Table.Head class="w-[10%] text-right">Cant.</Table.Head>
							<Table.Head class="w-[10%] text-right">Precio</Table.Head>
							<Table.Head class="w-[15%] text-right">Subtotal</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each order.items as item}
							<Table.Row>
								<Table.Cell class="font-mono text-xs">{item.product.sku}</Table.Cell>
								<Table.Cell>{item.product.name}</Table.Cell>
								<Table.Cell class="text-right font-medium">{item.quantity}</Table.Cell>
								<Table.Cell class="text-right">
									${Number(item.unitPrice).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
								</Table.Cell>
								<Table.Cell class="text-right font-semibold">
									${(Number(item.unitPrice) * item.quantity).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</div>

		<!-- Invoice Footer (Payments & Totals) -->
		<div class="grid grid-cols-2 gap-6 pt-4 border-t">
			<div>
				{#if paymentsToDisplay.length > 0}
					<h3 class="font-semibold text-muted-foreground text-sm uppercase">Pagos Registrados</h3>
					<div class="mt-2 space-y-1">
						{#each paymentsToDisplay as payment}
							<div class="flex justify-between max-w-xs text-sm">
								<span class="font-medium">
									{#if payment.method === 'CASH'}
										Efectivo
									{:else if payment.method === 'CARD'}
										Tarjeta
									{:else if payment.method === 'TRANSFER'}
										Transferencia Bancaria
									{/if}
								</span>
								<span class="font-mono font-semibold">
									${Number(payment.amount).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
								</span>
							</div>
						{/each}
					</div>
				{/if}
				{#if order.notes}
					<div class="mt-4">
						<h3 class="font-semibold text-muted-foreground text-sm uppercase">Notas</h3>
						<p class="text-sm mt-1 whitespace-pre-line text-muted-foreground">{order.notes}</p>
					</div>
				{/if}
			</div>
			<div class="flex flex-col items-end justify-start space-y-2">
				<div class="flex justify-between w-full max-w-xs text-muted-foreground">
					<span>Subtotal:</span>
					<span class="font-mono">${Number(order.subtotal).toLocaleString('es-AR', { minimumFractionDigits: 2 })}</span>
				</div>
				<div class="flex justify-between w-full max-w-xs text-lg font-bold border-t pt-2 mt-2">
					<span>Total General:</span>
					<span class="font-mono text-primary text-xl">
						${Number(order.total).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
					</span>
				</div>
			</div>
		</div>
	</div>
</div>

<style>
	@media print {
		/* Ocultar barra lateral y componentes no imprimibles */
		:global(aside), :global([data-sidebar]), :global(.print\:hidden) {
			display: none !important;
		}
		
		/* Optimizar contenedor de la página para impresión */
		:global(body), :global(html) {
			background: white !important;
			color: black !important;
			padding: 0 !important;
			margin: 0 !important;
		}

		#printable-invoice {
			width: 100% !important;
			max-width: 100% !important;
			border: none !important;
			box-shadow: none !important;
			padding: 0 !important;
			margin: 0 !important;
		}
	}
</style>
