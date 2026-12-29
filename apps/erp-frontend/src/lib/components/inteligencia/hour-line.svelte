<script lang="ts">
	import { formatMoney } from "$lib/format-price";
	import type { CommercialInsights } from "$lib/commercial-model";

	let { hours }: { hours: CommercialInsights["patterns"]["hours"] } = $props();

	const HEIGHT = 220;
	const PAD = { top: 30, right: 16, bottom: 24, left: 32 };
	const num = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

	// Drawn at real pixels (no viewBox scaling) so the text keeps its size on mobile.
	let measured = $state(0);
	const width = $derived(measured || 600);

	const peak = $derived(Math.max(...hours.map((h) => h.avgOrders)));
	const step = $derived([0.5, 1, 2, 5, 10, 20, 50, 100, 200].find((s) => peak / s <= 4) ?? 500);
	const top = $derived(Math.max(step, Math.ceil(peak / step) * step));
	const ticks = $derived(Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step));

	const slot = $derived((width - PAD.left - PAD.right) / (hours.length - 1));
	const x = (i: number) => PAD.left + i * slot;
	const y = (value: number) => HEIGHT - PAD.bottom - (value / top) * (HEIGHT - PAD.top - PAD.bottom);

	const line = $derived(hours.map((h, i) => `${i ? "L" : "M"}${x(i)},${y(h.avgOrders)}`).join(""));
	const area = $derived(`${line}L${x(hours.length - 1)},${y(0)}L${x(0)},${y(0)}Z`);

	/** Up to two local maxima, at least 4 hours apart so the callouts never collide. */
	const peaks = $derived.by(() => {
		const local = hours
			.map((h, i) => ({ ...h, i }))
			.filter(
				({ avgOrders, i }) =>
					avgOrders > 0 && avgOrders >= (hours[i - 1]?.avgOrders ?? 0) && avgOrders >= (hours[i + 1]?.avgOrders ?? 0)
			)
			.sort((a, b) => b.avgOrders - a.avgOrders);
		const second = local.find((p) => Math.abs(p.i - local[0].i) >= 4);
		return second ? [local[0], second] : local.slice(0, 1);
	});
	const anchor = (i: number) => (i < 2 ? "start" : i > hours.length - 3 ? "end" : "middle");
	const summary = $derived(peaks.map((p) => `${p.hour} h con ${num.format(p.avgOrders)} tickets`).join(" y "));
</script>

{#if peak <= 0}
	<p class="py-8 text-center text-sm text-muted-foreground">Todavía no hay días de venta comparables.</p>
{:else}
	<div bind:clientWidth={measured} class="w-full overflow-hidden">
		<svg {width} height={HEIGHT} role="img" aria-label="Tickets promedio por hora, de 9 a 23 h. Picos: {summary}." class="block tabular-nums">
			{#each ticks as tick (tick)}
				<line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} class="stroke-border" shape-rendering="crispEdges" />
				<text x={PAD.left - 8} y={y(tick)} dy="0.32em" text-anchor="end" class="fill-muted-foreground text-[11px]">{num.format(tick)}</text>
			{/each}
			{#each hours as h, i (h.hour)}
				{#if slot >= 30 || i % 2 === 0}
					<text x={x(i)} y={HEIGHT - 6} text-anchor="middle" class="fill-muted-foreground text-[11px]">{h.hour}</text>
				{/if}
			{/each}
			<path d={area} class="fill-chart-1/10" />
			<path d={line} fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" class="stroke-chart-1" />
			{#each peaks as p (p.hour)}
				<circle cx={x(p.i)} cy={y(p.avgOrders)} r="5" stroke-width="2" class="fill-chart-1 stroke-card" />
				<text x={x(p.i)} y={y(p.avgOrders) - 12} text-anchor={anchor(p.i)} class="fill-foreground text-xs font-semibold">
					{p.hour} h · {num.format(p.avgOrders)}
				</text>
			{/each}
			{#each hours as h, i (h.hour)}
				<rect x={x(i) - slot / 2} y="0" width={slot} height={HEIGHT} class="fill-transparent hover:fill-foreground/5">
					<title>{h.hour} h: {num.format(h.avgOrders)} tickets · {formatMoney(h.avgRevenue)}</title>
				</rect>
			{/each}
		</svg>
	</div>
	<details class="mt-2 text-xs">
		<summary class="cursor-pointer text-muted-foreground">Ver valores por hora</summary>
		<table class="mt-2 w-full tabular-nums">
			<thead class="text-muted-foreground">
				<tr><th class="py-1 text-left font-medium">Hora</th><th class="text-right font-medium">Tickets</th><th class="text-right font-medium">Facturación</th></tr>
			</thead>
			<tbody>
				{#each hours as h (h.hour)}
					<tr class="border-t"><td class="py-1">{h.hour} h</td><td class="text-right">{num.format(h.avgOrders)}</td><td class="text-right">{formatMoney(h.avgRevenue)}</td></tr>
				{/each}
			</tbody>
		</table>
	</details>
{/if}
