<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import PrinterIcon from "@lucide/svelte/icons/printer";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatDate, formatDateTime, formatMoney } from "$lib/format-price";
	import { PAYMENT_LABELS } from "$lib/labels";
	import { docNumber } from "$lib/day-report.js";
	import { shouldEmitInvoice } from "$lib/pos-invoicing";
	import { enhance } from "$app/forms";

	let { data, form } = $props();
	const order = $derived(data.order);
	const paymentsToDisplay = $derived(order.payments.filter((p) => p.method !== 'ACCOUNT'));

	const STATUS: Record<string, { label: string; class: string }> = {
		PENDING: { label: 'Borrador', class: 'bg-gray-100 text-gray-800 border-gray-200' },
		CONFIRMED: { label: 'Confirmado', class: 'bg-blue-100 text-blue-800 border-blue-200' },
		DELIVERED: { label: 'Entregado', class: 'bg-green-100 text-green-800 border-green-200' },
		CANCELLED: { label: 'Cancelado', class: 'bg-red-100 text-red-800 border-red-200' }
	};
	const status = $derived(STATUS[order.status] ?? STATUS.PENDING);
	const issued = $derived(order.invoices.find((i) => i.status === 'ISSUED'));
	const lastError = $derived(order.invoices.find((i) => i.status === 'ERROR'));
	const canInvoice = $derived(!issued && order.status !== 'CANCELLED' && shouldEmitInvoice(order.payments, true));
</script>

<PageHeader
	title="Detalle de Pedido"
	description="Consulta los detalles e imprime la factura del pedido."
	back="/ventas/pedidos"
	class="mb-6 print:hidden"
>
	<div class="flex items-center space-x-3">
		<form method="POST" action="?/updateStatus" class="flex items-center space-x-2">
			<select
				name="status"
				aria-label="Estado del pedido"
				class="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				value={order.status}
				onchange={(e) => e.currentTarget.form?.submit()}
			>
				{#each Object.entries(STATUS) as [value, s] (value)}
					<option {value}>{s.label}</option>
				{/each}
			</select>
		</form>

		{#if canInvoice}
			<form method="POST" action="?/facturar" use:enhance>
				<Button type="submit" variant="outline">Facturar</Button>
			</form>
		{/if}

		<Button onclick={() => window.print()}>
			<PrinterIcon class="mr-2 h-4 w-4" />
			Imprimir / PDF
		</Button>
	</div>
</PageHeader>

{#if form?.error}
	<p class="max-w-3xl mx-auto mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 print:hidden" role="alert">{form.error}</p>
{:else if !issued && lastError}
	<p class="max-w-3xl mx-auto mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 print:hidden">
		La factura falló: {lastError.arcaErrorMsg ?? 'error de ARCA'}. Podés reintentar con "Facturar".
	</p>
{/if}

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
				<p class="text-sm text-muted-foreground mt-1">Fecha: {formatDateTime(order.createdAt)}</p>
				{#if issued}
					<p class="text-sm font-mono mt-1">Factura C {docNumber(issued)}</p>
					<p class="text-xs text-muted-foreground font-mono">CAE {issued.cae} · Vto {issued.caeVto ? formatDate(issued.caeVto) : '-'}</p>
					{#if issued.isMock}
						<p class="text-xs font-semibold text-amber-700">Comprobante de prueba — sin validez fiscal</p>
					{/if}
				{/if}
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
					<span class="px-2.5 py-1 rounded-full text-xs font-semibold border {status.class}">
						{status.label}
					</span>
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
									{#if item.listPrice && Number(item.listPrice) - Number(item.unitPrice) > 0.01}
										<span class="line-through text-xs text-muted-foreground mr-1.5">{formatMoney(item.listPrice)}</span>
										<span class="font-semibold text-emerald-700">{formatMoney(item.unitPrice)}</span>
									{:else}
										{formatMoney(item.unitPrice)}
									{/if}
								</Table.Cell>
								<Table.Cell class="text-right font-semibold">
									{formatMoney(Number(item.unitPrice) * item.quantity)}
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
									{payment.method === 'TRANSFER' ? 'Transferencia Bancaria' : PAYMENT_LABELS[payment.method]}
								</span>
								<span class="font-mono font-semibold">
									{formatMoney(payment.amount)}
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
					<span class="font-mono">{formatMoney(order.subtotal)}</span>
				</div>
				<div class="flex justify-between w-full max-w-xs text-lg font-bold border-t pt-2 mt-2">
					<span>Total General:</span>
					<span class="font-mono text-primary text-xl">
						{formatMoney(order.total)}
					</span>
				</div>
			</div>
		</div>
	</div>
</div>

<style>
	@media print {
		/* Ocultar barra lateral y componentes no imprimibles */
		:global(aside), :global([data-sidebar]) {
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
