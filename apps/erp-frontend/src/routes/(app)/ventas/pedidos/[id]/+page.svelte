<script lang="ts">
	import ConfirmDialog, { FormConfirmation } from "$lib/components/confirm-dialog.svelte";
	import { Button } from '$lib/components/ui/button/index.js';
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import PageHeader from '$lib/components/page-header.svelte';
	import { formatDate, formatDateTime, formatMoney } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';
	import { docNumber } from '$lib/day-report.js';
	import { shouldEmitInvoice } from '$lib/pos-invoicing';
	import {
		buildInvoiceFilename,
		buildQuoteWhatsAppUrl,
		buildRepeatOrderWhatsAppUrl,
		computeVerifiableDiscount,
		resolveInvoiceDocMeta,
		WHOLESALE_WHATSAPP_DISPLAY
	} from '$lib/invoice-doc';
	import { enhance } from '$app/forms';
	import { canCancel, nextStatuses } from '$lib/order-status';

	let { data, form } = $props();
	let facturando = $state(false);
	const order = $derived(data.order);
	const settings = $derived(data.settings);
	const paymentsToDisplay = $derived(order.payments.filter((p) => p.method !== 'ACCOUNT'));

	const STATUS: Record<string, { label: string }> = {
		QUOTE: { label: 'Presupuesto' },
		PENDING: { label: 'Borrador' },
		CONFIRMED: { label: 'Confirmado' },
		DELIVERED: { label: 'Entregado' },
		CANCELLED: { label: 'Cancelado' }
	};

	const statusOptions = $derived([
		...nextStatuses(order.status),
		...(canCancel(order.status, { hasIssuedInvoice: order.invoices.some((i) => i.status === 'ISSUED') }) ? (['CANCELLED'] as const) : [])
	]);


	const issued = $derived(order.invoices.find((i) => i.status === 'ISSUED') ?? null);
	const lastError = $derived(order.invoices.find((i) => i.status === 'ERROR') ?? null);
	const canInvoice = $derived(
		!issued && order.status !== 'CANCELLED' && order.status !== 'QUOTE' && shouldEmitInvoice(order.payments, true)
	);

	const docMeta = $derived(resolveInvoiceDocMeta(order, issued));
	const invoiceNumber = $derived(issued ? docNumber(issued) : null);
	const discountInfo = $derived(computeVerifiableDiscount(order.items, order.total));

	const businessName = $derived(
		settings?.businessName?.replace(/\s+OS$/i, '').trim() || 'Sede de Bebidas'
	);
	const businessAddress = $derived(settings?.address?.trim() || 'Berutti 6306 · Mar del Plata');
	const clientDisplayName = $derived(
		order.status === 'QUOTE' && order.quoteName ? order.quoteName : order.client.businessName || order.client.name
	);
	const repeatOrderUrl = $derived(buildRepeatOrderWhatsAppUrl(docMeta.orderCode));
	const quoteWhatsAppUrl = $derived(
		buildQuoteWhatsAppUrl({
			phone: order.quoteName ? null : order.client.phone,
			clientName: clientDisplayName,
			orderCode: docMeta.orderCode,
			total: order.total,
			items: order.items.map((i) => ({ name: i.product?.name ?? i.description ?? 'Producto', quantity: i.quantity, subtotal: i.subtotal }))
		})
	);

	const paymentSummary = $derived.by(() => {
		if (order.quotePaymentMethod) return PAYMENT_LABELS[order.quotePaymentMethod];
		if (paymentsToDisplay.length === 0) return 'Cuenta corriente / A convenir';
		const labels = [
			...new Set(
				paymentsToDisplay.map((p) =>
					p.method === 'TRANSFER' ? 'Transferencia' : (PAYMENT_LABELS[p.method] ?? p.method)
				)
			)
		];
		return labels.join(' · ');
	});

	function printDocument() {
		const prevTitle = document.title;
		document.title = buildInvoiceFilename({
			kind: docMeta.kind,
			invoiceNumber,
			orderCode: docMeta.orderCode,
			clientName: clientDisplayName
		});
		const restore = () => {
			document.title = prevTitle;
			window.removeEventListener('afterprint', restore);
		};
		window.addEventListener('afterprint', restore);
		window.print();
	}

	const confirmation = new FormConfirmation();
</script>

<PageHeader
	title="Detalle de Pedido"
	description="Consultá los detalles e imprimí o descargá el comprobante en PDF."
	back="/ventas/pedidos"
	class="mb-6 print:hidden"
>
	<!-- Wraps: a quote shows five actions. -->
	<div class="flex flex-wrap items-center justify-end gap-3">
		<span class="text-sm text-muted-foreground">Estado: {STATUS[order.status]?.label ?? order.status}</span>
		{#if statusOptions.length > 0}
			<form
				method="POST"
				action="?/updateStatus" use:enhance={confirmation.submit((fields) => fields.get('status') === 'CANCELLED' ? '¿Cancelar el pedido? Se devuelve el stock y se anula la deuda en cuenta corriente.' : fields.get('status') === 'DELIVERED' ? '¿Ya se entregó el pedido? Después no se puede volver atrás.' : '')}
				class="flex items-center space-x-2"
			>
				<select
					name="status"
					aria-label="Nuevo estado del pedido"
					class="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				>
					{#each statusOptions as value (value)}
						<option {value}>{STATUS[value].label}</option>
					{/each}
				</select>
				<Button type="submit" disabled={confirmation.submitting} variant="outline">Aplicar</Button>
			</form>
		{/if}

		{#if order.status === 'QUOTE'}
			<form
				method="POST"
				class="order-last border-l pl-3" action="?/deleteQuote" use:enhance={confirmation.submit('¿Eliminar el presupuesto?')}
			>
				<Button type="submit" disabled={confirmation.submitting} variant="destructive">Eliminar presupuesto</Button>
			</form>
			<!-- Both re-open the order form prefilled; saving replaces this quote. -->
			<Button href="/ventas/pedidos/nuevo?quote={order.id}&edit=1" variant="outline">Editar presupuesto</Button>
			<Button href="/ventas/pedidos/nuevo?quote={order.id}" variant="outline">Confirmar pedido</Button>
			<!-- External: WhatsApp opens in its own tab. Text only; wa.me links cannot attach the PDF. -->
			<Button href={quoteWhatsAppUrl} target="_blank" rel="noopener noreferrer" variant="outline">Enviar por WhatsApp</Button>
		{/if}

		{#if canInvoice}
			<form
				method="POST"
				action="?/facturar"
				use:enhance={({ cancel }) => {
					if (facturando) return cancel();
					facturando = true;
					return async ({ update }) => {
						try { await update(); } finally { facturando = false; }
					};
				}}
			>
				<Button type="submit" variant="outline" disabled={facturando}>{facturando ? 'Facturando...' : 'Facturar'}</Button>
			</form>
		{/if}

		<Button onclick={printDocument}>
			<PrinterIcon class="mr-2 h-4 w-4" />
			Imprimir / PDF
		</Button>
	</div>
</PageHeader>

{#if form?.error}
	<p
		class="max-w-3xl mx-auto mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 print:hidden"
		role="alert"
	>
		{form.error}
	</p>
{:else if !issued && lastError}
	<p
		class="max-w-3xl mx-auto mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 print:hidden"
	>
		La factura falló: {lastError.arcaErrorMsg ?? 'error de ARCA'}. Podés reintentar con "Facturar".
	</p>
{/if}

{#if order.notes}
	<div
		class="max-w-3xl mx-auto mb-4 rounded-md border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-700 print:hidden"
	>
		<span class="font-semibold uppercase text-[11px] tracking-wider text-neutral-500 block mb-0.5">
			Notas internas (no se imprimen)
		</span>
		<p class="whitespace-pre-line">{order.notes}</p>
	</div>
{/if}

<div class="max-w-3xl mx-auto w-full" id="printable-invoice">
	<article
		class="relative overflow-hidden rounded-lg border border-neutral-200 bg-white text-[#0D0D0F] shadow-sm p-8 sm:p-10 print:rounded-none print:border-none print:shadow-none print:p-0"
	>
		{#if docMeta.isCancelled}
			<div
				class="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10"
				aria-hidden="true"
			>
				<span
					class="-rotate-25 border-4 border-neutral-900/20 px-8 py-2 text-6xl font-black tracking-[0.25em] text-neutral-900/15"
				>
					ANULADO
				</span>
			</div>
		{/if}

		<!-- Encabezado Editorial (div, no <header>: otras rutas tienen @media print { header { display: none } }) -->
		<div class="flex items-start justify-between gap-6 border-b-2 border-[#0D0D0F] pb-5">
			<div class="flex items-center gap-4 min-w-0">
				<img
					src="/logo-sede.png"
					alt={businessName}
					class="size-[72px] shrink-0 object-contain"
				/>
				<div class="min-w-0">
					<h1 class="text-2xl font-extrabold tracking-tight leading-none text-[#0D0D0F]">
						{businessName}
					</h1>
					<p class="mt-1.5 text-xs text-neutral-600 leading-snug">{businessAddress}</p>
					<p class="text-xs text-neutral-600 leading-snug">
						WhatsApp Mayorista: {WHOLESALE_WHATSAPP_DISPLAY}
					</p>
					<p class="text-xs text-neutral-500 leading-snug">
						sededebebidas.com.ar{#if issued?.cuit} · <span class="font-mono">CUIT {issued.cuit}</span>{/if}
					</p>
				</div>
			</div>

			<div class="flex items-start gap-3 shrink-0 text-right">
				{#if docMeta.letter}
					<div
						class="flex flex-col items-center justify-center border-2 border-[#0D0D0F] px-3 py-1.5 leading-none"
					>
						<span class="text-2xl font-black text-[#0D0D0F]">{docMeta.letter}</span>
						<span class="mt-0.5 text-[8px] font-bold tracking-wider uppercase text-neutral-600">
							COD. 11
						</span>
					</div>
				{/if}
				<div>
					<h2 class="text-xl font-extrabold tracking-tight leading-none text-[#0D0D0F]">
						{docMeta.title}
					</h2>
					{#if invoiceNumber}
						<p class="mt-1.5 text-sm font-mono font-bold text-[#0D0D0F]">N.º {invoiceNumber}</p>
					{:else}
						<p class="mt-1.5 text-sm font-mono font-bold text-[#0D0D0F]">
							Pedido #{docMeta.orderCode}
						</p>
					{/if}
					<p class="mt-1 text-xs text-neutral-600 tabular-nums">
						Fecha: {formatDateTime(order.createdAt)}
					</p>
					{#if docMeta.subtitle}
						<p class="mt-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
							{docMeta.subtitle}
						</p>
					{/if}
				</div>
			</div>
		</div>

		{#if docMeta.isMock}
			<div
				class="mt-4 border border-dashed border-[#0D0D0F] bg-neutral-100 px-3 py-1.5 text-center text-[11px] font-bold tracking-widest uppercase text-[#0D0D0F]"
			>
				Comprobante de prueba — Sin validez fiscal
			</div>
		{/if}

		<!-- Cliente y Metadatos del Pedido -->
		<section class="mt-5 grid grid-cols-2 gap-6 border-b border-neutral-200 pb-5 text-sm">
			<div>
				<p class="text-[10px] font-bold uppercase tracking-widest text-neutral-500">Cliente</p>
				<p class="mt-1 text-base font-bold leading-snug text-[#0D0D0F]">{clientDisplayName}</p>
				{#if order.quoteName && order.status !== 'QUOTE'}
					<p class="mt-0.5 text-xs text-neutral-600">Referencia: {order.quoteName}</p>
				{:else if !order.quoteName && order.client.businessName && order.client.name && order.client.name !== order.client.businessName}
					<p class="mt-0.5 text-xs text-neutral-600">Contacto: {order.client.name}</p>
				{/if}
				{#if !order.quoteName && order.client.cuit}
					<p class="mt-0.5 text-xs font-mono text-neutral-600">CUIT: {order.client.cuit}</p>
				{/if}
			</div>

			<div class="text-right space-y-1.5">
				<div>
					<p class="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
						Referencia de pedido
					</p>
					<p class="mt-0.5 text-sm font-mono font-semibold text-[#0D0D0F]">
						#{docMeta.orderCode}
					</p>
				</div>
				<div>
					<p class="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
						Condición de pago
					</p>
					<p class="mt-0.5 text-xs font-medium text-neutral-800">{paymentSummary}</p>
				</div>
			</div>
		</section>

		<!-- Detalle de Productos -->
		<section class="invoice-items mt-5">
			<div class="overflow-x-auto print:overflow-visible">
			<table class="w-full border-collapse text-sm">
				<thead>
					<tr class="bg-[#0D0D0F] text-white">
						<th
							class="py-2.5 pl-3 pr-2 text-left text-[11px] font-bold uppercase tracking-wider"
						>
							Producto
						</th>
						<th
							class="w-[12%] py-2.5 px-2 text-right text-[11px] font-bold uppercase tracking-wider"
						>
							Cant.
						</th>
						<th
							class="w-[20%] py-2.5 px-2 text-right text-[11px] font-bold uppercase tracking-wider"
						>
							Precio Unit.
						</th>
						<th
							class="w-[22%] py-2.5 pl-2 pr-3 text-right text-[11px] font-bold uppercase tracking-wider"
						>
							Importe
						</th>
					</tr>
				</thead>
				<tbody>
					{#each order.items as item (item.id)}
						<tr class="border-b border-neutral-200 align-top">
							<td class="py-2.5 pl-3 pr-2 font-medium text-[#0D0D0F]">
								{item.product.name}
							</td>
							<td class="py-2.5 px-2 text-right tabular-nums font-medium text-neutral-800">
								{item.quantity}
							</td>
							<td class="py-2.5 px-2 text-right tabular-nums text-neutral-800">
								{formatMoney(item.unitPrice)}
							</td>
							<td class="py-2.5 pl-2 pr-3 text-right tabular-nums font-semibold text-[#0D0D0F]">
								{formatMoney(Number(item.unitPrice) * item.quantity)}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
			</div>
		</section>

		<!-- Pagos y Totales -->
		<section class="mt-6 grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-6 items-start">
			<div>
				{#if paymentsToDisplay.length > 0}
					<p class="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
						Pagos registrados
					</p>
					<div class="mt-2 space-y-1 max-w-xs text-xs">
						{#each paymentsToDisplay as payment (payment.id)}
							<div class="flex justify-between gap-4">
								<span class="text-neutral-700">
									{payment.method === 'TRANSFER'
										? 'Transferencia bancaria'
										: (PAYMENT_LABELS[payment.method] ?? payment.method)}
								</span>
								<span class="tabular-nums font-semibold text-[#0D0D0F]">
									{formatMoney(payment.amount)}
								</span>
							</div>
						{/each}
					</div>
				{/if}

				{#if issued?.cae}
					<div class="mt-4 pt-3 border-t border-neutral-200 text-[11px] text-neutral-600 space-y-0.5">
						<p class="font-mono">
							<span class="font-semibold text-[#0D0D0F]">CAE:</span>
							{issued.cae}
						</p>
						{#if issued.caeVto}
							<p class="font-mono">
								<span class="font-semibold text-[#0D0D0F]">Vto. CAE:</span>
								{formatDate(issued.caeVto, 'UTC')}
							</p>
						{/if}
					</div>
				{/if}
			</div>

			<div class="sm:ml-auto print:ml-auto w-full sm:max-w-[270px] print:max-w-[270px] space-y-1.5 text-sm">
				{#if discountInfo}
					<div class="flex justify-between text-neutral-600">
						<span>Subtotal lista</span>
						<span class="tabular-nums">{formatMoney(discountInfo.listSubtotal)}</span>
					</div>
					<div class="flex justify-between font-medium text-[#0D0D0F]">
						<span>Bonificación aplicada</span>
						<span class="tabular-nums">−{formatMoney(discountInfo.discount)}</span>
					</div>
				{/if}

				<div
					class="flex items-baseline justify-between border-t-2 border-[#C8102E] pt-2.5 mt-2"
				>
					<span class="text-sm font-extrabold uppercase tracking-wider text-[#0D0D0F]">
						Total
					</span>
					<span class="text-xl font-extrabold tabular-nums text-[#0D0D0F]">
						{formatMoney(order.total)}
					</span>
				</div>
			</div>
		</section>

		<!-- Conformidad de entrega (solo en Remito) -->
		{#if docMeta.showReceivedConform}
			<section class="mt-10 pt-5 border-t border-dashed border-neutral-300 text-xs text-neutral-600">
				<p class="text-[10px] font-bold uppercase tracking-widest text-neutral-500 mb-6">
					Recibí conforme
				</p>
				<div class="grid grid-cols-3 gap-6">
					<div class="border-t border-neutral-400 pt-1.5 text-center">Firma</div>
					<div class="border-t border-neutral-400 pt-1.5 text-center">Aclaración</div>
					<div class="border-t border-neutral-400 pt-1.5 text-center">Observaciones / Fecha</div>
				</div>
			</section>
		{/if}

		<!-- Pie sobrio de contacto y recompra -->
		<footer class="mt-8 border-t border-neutral-200 pt-3 text-center text-[11px] text-neutral-600">
			<p>
				Pedidos mayoristas por WhatsApp ·
				<a
					href={repeatOrderUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="font-semibold text-[#0D0D0F] no-underline"
				>
					{WHOLESALE_WHATSAPP_DISPLAY}
				</a>
				· sededebebidas.com.ar
			</p>
			{#if settings?.ticketFooter}
				<p class="mt-0.5 text-[10px] text-neutral-500">{settings.ticketFooter}</p>
			{/if}
		</footer>
	</article>
</div>

<style>
	@page {
		size: A4;
		margin: 12mm;
	}

	@media print {
		:global(body),
		:global(html) {
			background: white !important;
			color: #0d0d0f !important;
			padding: 0 !important;
			margin: 0 !important;
			-webkit-print-color-adjust: exact !important;
			print-color-adjust: exact !important;
		}

		#printable-invoice {
			width: 100% !important;
			max-width: 100% !important;
			padding: 0 !important;
			margin: 0 !important;
		}

		#printable-invoice thead {
			display: table-header-group;
		}

		/* The items section may split across pages: keeping it whole pushed long
		   orders to page 2 and left page 1 blank. Rows still never split. */
		#printable-invoice tr,
		#printable-invoice section:not(.invoice-items),
		#printable-invoice footer {
			break-inside: avoid;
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
