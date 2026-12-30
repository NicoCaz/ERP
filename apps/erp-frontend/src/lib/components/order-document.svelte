<script lang="ts" module>
	import type { QuoteDoc } from '$lib/invoice-doc';

	/** What the printed document reads; any order with its items, payments and invoices fits. */
	export type OrderDoc = Omit<QuoteDoc, 'items'> & {
		status: string;
		createdAt: Date | string;
		quotePaymentMethod: string | null;
		notes: string | null;
		client: { cuit: string | null; address: string | null; phone: string | null };
		payments: { id: string; method: string; amount: string }[];
		invoices: {
			status: string; isMock: boolean; cuit: string; puntoDeVenta: number; numero: number | null;
			cae: string | null; caeVto: Date | string | null;
		}[];
		items: (QuoteDoc['items'][number] & { id: string; listPrice: string; unitPrice: string })[];
	};
	type Settings = { businessName: string | null; address: string | null; ticketFooter: string | null } | null;
</script>

<script lang="ts">
	import { formatDate, formatDateTime, formatMoney } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';
	import { docNumber } from '$lib/day-report.js';
	import { isWalkIn } from '$lib/delivery';
	import {
		buildInvoiceFilename,
		buildRepeatOrderWhatsAppUrl,
		computeVerifiableDiscount,
		orderClientName,
		resolveInvoiceDocMeta,
		WHOLESALE_WHATSAPP_DISPLAY
	} from '$lib/invoice-doc';

	let { order, settings }: { order: OrderDoc; settings: Settings } = $props();

	const issued = $derived(order.invoices.find((i) => i.status === 'ISSUED') ?? null);
	const paymentsToDisplay = $derived(order.payments.filter((p) => p.method !== 'ACCOUNT'));
	const docMeta = $derived(resolveInvoiceDocMeta(order, issued));
	const invoiceNumber = $derived(issued ? docNumber(issued) : null);
	const discountInfo = $derived(computeVerifiableDiscount(order.items, order.total));

	const businessName = $derived(
		settings?.businessName?.replace(/\s+OS$/i, '').trim() || 'Sede de Bebidas'
	);
	const businessAddress = $derived(settings?.address?.trim() || 'Berutti 6306 · Mar del Plata');
	const clientDisplayName = $derived(orderClientName(order));
	const repeatOrderUrl = $derived(buildRepeatOrderWhatsAppUrl(docMeta.orderCode));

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

	/** Prints with the title that becomes the PDF file name. */
	export function print() {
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
</script>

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
				{#if order.client.address && !isWalkIn(order)}
					<p class="mt-0.5 text-xs text-neutral-600">Dirección: {order.client.address}</p>
				{/if}
				{#if order.notes}
					<p class="mt-0.5 whitespace-pre-line break-words text-xs text-neutral-600">Entrega: {order.notes}</p>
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
	/* Named on purpose: a plain @page stays loaded and would also resize the register's thermal tickets. */
	@page order-document {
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
			page: order-document;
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
