<script lang="ts">
	import { formatMoney } from "$lib/format-price";

	let { data } = $props();

	const cards = $derived([
		{ label: "Ventas del Día", value: formatMoney(data.todaySalesTotal) },
		{ label: "Pedidos del Día", value: data.activeOrdersCount },
		{ label: "Cobranza del Día", value: formatMoney(data.todayPaymentsTotal) }
	]);
</script>

<div class="grid auto-rows-min gap-4 md:grid-cols-3">
	{#each cards as card (card.label)}
		<div class="bg-card border rounded-xl p-6 flex flex-col justify-between h-32 shadow-sm">
			<span class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{card.label}</span>
			<span class="text-3xl font-extrabold text-primary">{card.value}</span>
		</div>
	{/each}
</div>
<div class="bg-muted/50 min-h-screen flex-1 rounded-xl md:min-h-min p-4">
	<h2 class="text-2xl font-bold mb-4">Bienvenido al ERP</h2>
	<p class="text-muted-foreground">Utilizá el menú lateral para navegar por los módulos.</p>
</div>
