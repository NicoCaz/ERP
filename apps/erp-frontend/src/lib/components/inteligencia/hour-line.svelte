<script lang="ts">
	import type { CommercialInsights } from "$lib/commercial-model";

	let { hours }: { hours: CommercialInsights["patterns"]["hours"] } = $props();

	const maxOrders = $derived(Math.max(0, ...hours.map((h) => h.avgOrders)));

	/** Up to two local peaks, at least 4 hours apart, sorted chronologically. */
	const peaks = $derived.by(() => {
		const local = hours
			.map((h, i) => ({ ...h, i }))
			.filter(
				({ avgOrders, i }) =>
					avgOrders > 0 && avgOrders >= (hours[i - 1]?.avgOrders ?? 0) && avgOrders >= (hours[i + 1]?.avgOrders ?? 0)
			)
			.sort((a, b) => b.avgOrders - a.avgOrders);
		if (!local.length) return [];
		const second = local.find((p) => Math.abs(p.i - local[0].i) >= 4);
		return (second ? [local[0], second] : [local[0]]).sort((a, b) => a.hour - b.hour);
	});

	const peakSet = $derived(new Set(peaks.map((p) => p.hour)));

	const headline = $derived.by(() => {
		if (!peaks.length) return "Horarios con más movimiento";
		if (peaks.length === 1) return `La hora con más gente es a las ${peaks[0].hour} h`;
		return `La gente viene más a las ${peaks[0].hour} h y a las ${peaks[1].hour} h`;
	});
</script>

<div class="space-y-3 tabular-nums">
	<div>
		<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Horarios del local (9 a 23 h)</p>
		<h3 class="mt-0.5 text-base font-bold">{headline}</h3>
	</div>

	{#if maxOrders <= 0}
		<p class="py-6 text-center text-sm text-muted-foreground">Todavía no hay días de venta comparables.</p>
	{:else}
		<div
			class="grid h-36 grid-cols-15 items-end gap-1 pt-6 sm:gap-1.5"
			role="img"
			aria-label="{headline}. Promedio de ventas por hora entre las 9 y las 23."
		>
			{#each hours as h (h.hour)}
				{@const isPeak = peakSet.has(h.hour)}
				{@const pct = Math.max(4, Math.round((h.avgOrders / maxOrders) * 100))}
				<div class="flex h-full flex-col items-center justify-end">
					{#if isPeak}
						<span class="mb-1 text-[11px] font-bold text-chart-1">{Math.round(h.avgOrders)}</span>
					{/if}
					<div
						class="w-full rounded-t {isPeak ? 'bg-chart-1' : 'bg-muted'}"
						style:height="{pct}%"
						title="{h.hour} h: unas {Math.round(h.avgOrders)} ventas"
					></div>
					<span class="mt-1.5 text-[10px] {isPeak ? 'font-bold text-foreground' : 'text-muted-foreground'}">
						{h.hour}
					</span>
				</div>
			{/each}
		</div>
		<p class="text-xs text-muted-foreground">Ventas promedio por hora. Los números marcados son los picos del día.</p>
	{/if}
</div>
