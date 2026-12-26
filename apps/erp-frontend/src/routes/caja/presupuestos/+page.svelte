<script lang="ts">
	import type { PageProps } from './$types';
	import OrderForm from '../../(app)/ventas/pedidos/nuevo/order-form.svelte';
	import PageHeader from '$lib/components/page-header.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import Pagination from '$lib/components/pagination.svelte';
	import SearchForm from '$lib/components/search-form.svelte';
	import { formatDateTime, formatMoney } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';

	let { data, form }: PageProps = $props();
	const back = $derived(data.user?.role === 'CAJERO_DISTRIBUIDORA' ? '/caja/distribuidora' : '/caja');
</script>

<svelte:head><title>Presupuestos · Caja</title></svelte:head>

<main class="mx-auto max-w-7xl p-4 md:p-6">
	<PageHeader
		title={data.history ? 'Presupuestos anteriores' : 'Presupuestos'}
		back={data.history ? '/caja/presupuestos' : back}
		description="Administración revisa e imprime los presupuestos guardados."
	>
		<div class="flex items-center gap-4">
			{#if data.history}
				<Button href="/caja/presupuestos">Nuevo presupuesto</Button>
			{:else}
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
					</div>
				</details>
			{:else}
				<p class="p-6 text-center text-sm text-muted-foreground">No hay presupuestos para mostrar.</p>
			{/each}
		</div>
		<Pagination total={data.history.total} limit={data.history.limit} />
	{:else if form?.savedNumber}
		<section class="space-y-4 rounded-lg border bg-card p-6">
			<h2 role="status" class="text-lg font-semibold">Presupuesto #{form.savedNumber} guardado</h2>
			<p class="text-sm text-muted-foreground">No se registró una venta ni se descontó stock.</p>
			<div class="flex flex-wrap gap-3">
				<Button href="/caja/presupuestos" data-sveltekit-reload>Nuevo presupuesto</Button>
				<Button href={back} variant="outline">Volver a Caja</Button>
			</div>
		</section>
	{:else if data.options}
		<OrderForm data={{ ...data.options, user: data.user }} {form} quoteOnly />
	{/if}
</main>
