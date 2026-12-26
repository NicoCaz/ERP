<script lang="ts">
	import type { PageProps } from './$types';
	import OrderForm from '../../(app)/ventas/pedidos/nuevo/order-form.svelte';
	import PageHeader from '$lib/components/page-header.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import OrderDocument from '$lib/components/order-document.svelte';
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import { quoteWhatsAppUrl } from '$lib/invoice-doc';
	import Pagination from '$lib/components/pagination.svelte';
	import SearchForm from '$lib/components/search-form.svelte';
	import { formatDateTime, formatMoney } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';

	let { data, form }: PageProps = $props();
	const back = $derived(data.user?.role === 'CAJERO_DISTRIBUIDORA' ? '/caja/distribuidora' : '/caja');
	const title = $derived(
		data.history ? 'Presupuestos anteriores'
		: data.detail ? `Presupuesto #${data.detail.order.orderNumber}`
		: data.options?.quote ? `Modificar presupuesto #${data.options.quote.orderNumber}`
		: 'Presupuestos'
	);
	let doc = $state<ReturnType<typeof OrderDocument>>();
</script>

<svelte:head><title>Presupuestos · Caja</title></svelte:head>

<main class="mx-auto max-w-7xl p-4 md:p-6 print:max-w-none print:p-0">
	<PageHeader
		{title}
		back={data.detail || data.options?.quote ? '/caja/presupuestos?ver=anteriores' : data.history ? '/caja/presupuestos' : back}
		description="Armá, modificá, imprimí o enviá presupuestos. No registran ventas."
		class="mb-6 print:hidden"
	>
		<div class="flex flex-wrap items-center gap-3">
			{#if data.detail}
				<Button onclick={() => doc?.print()}><PrinterIcon class="mr-2 h-4 w-4" /> Imprimir / PDF</Button>
				<!-- Text only: wa.me links cannot attach the PDF. -->
				<Button href={quoteWhatsAppUrl(data.detail.order)} target="_blank" rel="noopener noreferrer" variant="outline">Enviar por WhatsApp</Button>
				<Button href="/caja/presupuestos?editar={data.detail.order.id}" variant="outline">Modificar</Button>
			{/if}
			{#if !data.options || data.options.quote}
				<Button href="/caja/presupuestos" variant="outline">Nuevo presupuesto</Button>
			{/if}
			{#if data.options && !data.options.quote}
				<Button href="/caja/presupuestos?ver=anteriores" variant="outline">Ver anteriores</Button>
			{/if}
			<a href="/caja/logout" class="text-sm hover:underline">Cerrar sesión</a>
		</div>
	</PageHeader>
	{#if data.history}
		<p class="text-sm text-muted-foreground">Los presupuestos que administración confirma o elimina dejan de aparecer acá.</p>
		<SearchForm placeholder="Buscar por cliente o Nro..." total={data.history.total} noun="presupuesto" preserveParams={['ver']} />
		<div class="divide-y rounded-lg border bg-card">
			{#each data.history.quotes as quote (quote.id)}
				<details>
					<summary class="cursor-pointer px-4 py-3 hover:bg-muted/50">
						<span class="inline-flex w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-4 gap-y-1 align-middle">
							<span class="font-mono text-sm">#{quote.orderNumber}</span>
							<span class="min-w-40 flex-1 font-medium">{quote.clientName}</span>
							<span class="text-sm text-muted-foreground">{formatDateTime(quote.createdAt)}</span>
							<span class="w-32 text-right font-bold tabular-nums">{formatMoney(quote.total)}</span>
						</span>
					</summary>
					<div class="space-y-3 overflow-x-auto px-4 pb-4 text-sm">
						<table class="w-full">
							<thead class="text-left text-xs text-muted-foreground">
								<tr>
									<th class="py-1 font-medium">Producto</th>
									<th class="py-1 text-right font-medium">Cant.</th>
									<th class="py-1 text-right font-medium">P. unit.</th>
									<th class="py-1 text-right font-medium">Subtotal</th>
								</tr>
							</thead>
							<tbody class="divide-y">
								{#each quote.items as item (item.id)}
									<tr>
										<td class="py-1.5">{item.name}</td>
										<td class="py-1.5 text-right tabular-nums">{item.quantity}</td>
										<td class="py-1.5 text-right tabular-nums">{formatMoney(item.unitPrice)}</td>
										<td class="py-1.5 text-right tabular-nums">{formatMoney(item.subtotal)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
						{#if quote.paymentMethod}<p>Pago previsto: {PAYMENT_LABELS[quote.paymentMethod]}</p>{/if}
						{#if quote.notes}<p class="whitespace-pre-line">Notas: {quote.notes}</p>{/if}
						<div class="flex flex-wrap gap-2">
							<Button size="sm" href="/caja/presupuestos?ver={quote.id}">Imprimir o enviar</Button>
							<Button size="sm" variant="outline" href="/caja/presupuestos?editar={quote.id}">Modificar</Button>
						</div>
					</div>
				</details>
			{:else}
				<p class="p-6 text-center text-sm text-muted-foreground">No hay presupuestos para mostrar.</p>
			{/each}
		</div>
		<Pagination total={data.history.total} limit={data.history.limit} />
	{:else if data.detail}
		{#if data.detail.order.notes}
			<p class="mx-auto mb-4 max-w-3xl whitespace-pre-line rounded-md border bg-card px-4 py-3 text-sm print:hidden">Notas (no se imprimen): {data.detail.order.notes}</p>
		{/if}
		<OrderDocument bind:this={doc} order={data.detail.order} settings={data.detail.settings} />
	{:else if data.options}
		<!-- Without the key, "Nuevo presupuesto" from an open quote would keep its cart. -->
		{#key data.options.quote?.id}
			<OrderForm data={{ ...data.options, user: data.user }} {form} quoteOnly />
		{/key}
	{/if}
</main>
