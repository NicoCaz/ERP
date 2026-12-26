<script lang="ts">
	import type { PageProps } from './$types';
	import OrderForm from '../../(app)/ventas/pedidos/nuevo/order-form.svelte';
	import PageHeader from '$lib/components/page-header.svelte';
	import { Button } from '$lib/components/ui/button/index.js';

	let { data, form }: PageProps = $props();
	const back = $derived(data.user?.role === 'CAJERO_DISTRIBUIDORA' ? '/caja/distribuidora' : '/caja');
</script>

<svelte:head><title>Presupuestos · Caja</title></svelte:head>

<main class="mx-auto max-w-7xl p-4 md:p-6">
	<PageHeader title="Presupuestos" {back} description="Administración revisa e imprime los presupuestos guardados.">
		<a href="/caja/logout" class="text-sm hover:underline">Cerrar sesión</a>
	</PageHeader>
	{#if form?.savedNumber}
		<section class="space-y-4 rounded-lg border bg-card p-6">
			<h2 role="status" class="text-lg font-semibold">Presupuesto #{form.savedNumber} guardado</h2>
			<p class="text-sm text-muted-foreground">No se registró una venta ni se descontó stock.</p>
			<div class="flex flex-wrap gap-3">
				<Button href="/caja/presupuestos" data-sveltekit-reload>Nuevo presupuesto</Button>
				<Button href={back} variant="outline">Volver a Caja</Button>
			</div>
		</section>
	{:else}
		<OrderForm {data} {form} quoteOnly />
	{/if}
</main>
