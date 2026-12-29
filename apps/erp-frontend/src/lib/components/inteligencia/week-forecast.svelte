<script lang="ts" module>
	import type { Confidence } from "$lib/commercial-model";

	export const CONFIDENCE: Record<Confidence, { label: string; class: string }> = {
		baja: { label: "Confianza baja", class: "border-border bg-muted text-muted-foreground" },
		media: { label: "Confianza media", class: "border-blue-200 bg-blue-50 text-blue-800" },
		alta: { label: "Confianza alta", class: "border-emerald-200 bg-emerald-50 text-emerald-800" }
	};
</script>

<script lang="ts">
	import { Badge } from "$lib/components/ui/badge/index.js";
	import SunIcon from "@lucide/svelte/icons/sun";
	import CloudSunIcon from "@lucide/svelte/icons/cloud-sun";
	import CloudIcon from "@lucide/svelte/icons/cloud";
	import CloudFogIcon from "@lucide/svelte/icons/cloud-fog";
	import CloudDrizzleIcon from "@lucide/svelte/icons/cloud-drizzle";
	import CloudRainIcon from "@lucide/svelte/icons/cloud-rain";
	import CloudSnowIcon from "@lucide/svelte/icons/cloud-snow";
	import CloudLightningIcon from "@lucide/svelte/icons/cloud-lightning";
	import type { DayProjection } from "$lib/commercial-model";

	let { week }: { week: DayProjection[] } = $props();

	const DOW = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
	const ROWS = ["Temperatura", "Lluvia y viento", "Tickets esperados", "Consumo esperado"];
	const num = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
	const compact = new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 });

	const temps = $derived(week.flatMap((d) => [d.tmin, d.tmax]).filter((t) => t !== null));
	const tempMin = $derived(Math.min(...temps) - 1);
	const tempMax = $derived(Math.max(...temps) + 1);
	const ordersMax = $derived(Math.max(1, ...week.flatMap((d) => [d.projectedOrders?.high ?? 0, d.normalDowOrders ?? 0])));

	/** WMO weather interpretation codes. */
	function weatherOf(wmo: number) {
		if (wmo === 0) return { icon: SunIcon, label: "Despejado" };
		if (wmo <= 2) return { icon: CloudSunIcon, label: "Algo nublado" };
		if (wmo === 3) return { icon: CloudIcon, label: "Nublado" };
		if (wmo <= 48) return { icon: CloudFogIcon, label: "Niebla" };
		if (wmo <= 57) return { icon: CloudDrizzleIcon, label: "Llovizna" };
		if (wmo <= 67) return { icon: CloudRainIcon, label: "Lluvia" };
		if (wmo <= 77) return { icon: CloudSnowIcon, label: "Nieve" };
		if (wmo <= 82) return { icon: CloudRainIcon, label: "Chaparrones" };
		if (wmo <= 86) return { icon: CloudSnowIcon, label: "Nieve" };
		return { icon: CloudLightningIcon, label: "Tormenta" };
	}

	/**
	 * Strongest signals for a day. A category can come from both rain and heat: opposite
	 * directions cancel out, so it is left out instead of shown as a contradiction.
	 */
	function signalsOf(day: DayProjection) {
		const strong = day.categorySignals.filter((s) => Math.abs(s.deltaPct) >= 10 && s.days >= 3);
		return strong
			.filter((s, i) => {
				const same = strong.filter((o) => o.category === s.category);
				return same.every((o) => o.deltaPct > 0 === s.deltaPct > 0) && strong.findIndex((o) => o.category === s.category) === i;
			})
			.sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct))
			.slice(0, 3);
	}

	const position = (value: number, min: number, max: number) => ((value - min) / (max - min)) * 100;
</script>

<!-- Range bar on a scale shared by the week: horizontal in the stacked layout, vertical in the 7-column one. -->
{#snippet range(low: number, high: number, min: number, max: number, color: string, mid?: number, normal?: number | null)}
	{@const start = position(low, min, max)}
	<div class="relative my-2 h-3 rounded-full bg-muted @4xl:mx-auto @4xl:h-24 @4xl:w-4" aria-hidden="true">
		<div
			class="absolute inset-y-0 left-(--start) w-(--size) rounded-full @4xl:inset-x-0 @4xl:top-auto @4xl:bottom-(--start) @4xl:h-(--size) @4xl:w-auto {color}"
			style:--start="{start}%"
			style:--size="{position(high, min, max) - start}%"
		></div>
		{#if mid !== undefined}
			<div
				class="absolute -inset-y-0.5 left-(--at) w-0.5 -translate-x-1/2 bg-chart-1 @4xl:-inset-x-0.5 @4xl:top-auto @4xl:bottom-(--at) @4xl:h-0.5 @4xl:w-auto @4xl:translate-x-0 @4xl:translate-y-1/2"
				style:--at="{position(mid, min, max)}%"
			></div>
		{/if}
		{#if normal != null}
			<div
				class="absolute top-1/2 left-(--at) size-2 -translate-1/2 rounded-full bg-foreground ring-2 ring-card @4xl:top-auto @4xl:bottom-(--at) @4xl:left-1/2 @4xl:translate-y-1/2"
				style:--at="{position(normal, min, max)}%"
			></div>
		{/if}
	</div>
{/snippet}

<!-- Each day spans the same subgrid rows, so the strips stay aligned across the week. -->
<div class="@container tabular-nums">
	<div class="grid gap-3 @4xl:grid-cols-[5.5rem_repeat(7,minmax(0,1fr))] @4xl:grid-rows-[repeat(5,auto)] @4xl:gap-x-2 @4xl:gap-y-0">
		<div class="row-span-5 hidden grid-rows-subgrid text-xs font-medium text-muted-foreground @4xl:grid" aria-hidden="true">
			<span></span>
			{#each ROWS as row (row)}
				<span class="border-t py-3">{row}</span>
			{/each}
		</div>

		{#each week as day (day.date)}
			{@const signals = signalsOf(day)}
			<article
				aria-label="{DOW[day.dow]} {day.date.slice(8)}/{day.date.slice(5, 7)}"
				class="rounded-lg border p-3 @4xl:row-span-5 @4xl:grid @4xl:grid-cols-[minmax(0,1fr)] @4xl:grid-rows-subgrid @4xl:p-0 @4xl:text-center {day.specialLabel ? 'border-amber-300 bg-amber-50/50' : ''}"
			>
				<header class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 @4xl:flex-col @4xl:justify-start @4xl:px-0.5 @4xl:py-3">
					<h3 class="text-sm font-bold">{DOW[day.dow]} {day.date.slice(8)}/{day.date.slice(5, 7)}</h3>
					{#if day.projectedOrders}
						<Badge class="px-1.5 {CONFIDENCE[day.confidence].class}">{CONFIDENCE[day.confidence].label}</Badge>
					{:else}
						<Badge variant="outline">Sin proyección</Badge>
					{/if}
					{#if day.specialLabel}
						<p class="w-full text-xs font-semibold text-amber-900">{day.specialLabel}</p>
					{/if}
				</header>

				<div class="mt-2 border-t pt-2 @4xl:mt-0 @4xl:px-1.5 @4xl:py-3">
					{#if day.tmin !== null && day.tmax !== null}
						<p class="flex justify-between text-sm @4xl:justify-center">
							<span class="text-muted-foreground @4xl:hidden">Temperatura</span>
							<span><span class="text-muted-foreground">{Math.round(day.tmin)}°</span> – <strong>{Math.round(day.tmax)}°</strong></span>
						</p>
						{@render range(day.tmin, day.tmax, tempMin, tempMax, "bg-chart-2")}
					{:else}
						<p class="text-xs text-muted-foreground">Sin pronóstico</p>
					{/if}
				</div>

				<div class="border-t py-2 text-xs @4xl:px-1.5 @4xl:py-3">
					{#if day.wmo !== null}
						{@const weather = weatherOf(day.wmo)}
						<div class="flex flex-wrap items-center gap-x-3 gap-y-1 @4xl:flex-col">
							<span class="flex items-center gap-1.5 font-medium @4xl:flex-col @4xl:gap-1">
								<weather.icon class="size-5 text-muted-foreground" aria-hidden="true" />
								{weather.label}
							</span>
							<span>
								<span class="text-muted-foreground">Lluvia</span>
								{num.format(day.rainMm ?? 0)} mm{#if day.rainProbMax !== null}{" "}({Math.round(day.rainProbMax)}%){/if}
							</span>
							{#if day.windMax !== null}
								<span><span class="text-muted-foreground">Viento</span> {Math.round(day.windMax)} km/h</span>
							{/if}
						</div>
					{:else}
						<p class="text-muted-foreground">Sin pronóstico</p>
					{/if}
				</div>

				<div class="border-t pt-2 text-xs @4xl:px-1.5 @4xl:py-3">
					{#if day.specialLabel}
						<p class="font-medium text-amber-900">Fecha especial: el patrón normal no aplica</p>
					{:else if day.projectedOrders}
						<p class="flex justify-between text-sm @4xl:justify-center">
							<span class="text-muted-foreground @4xl:hidden">Tickets esperados</span>
							<strong>{day.projectedOrders.low} – {day.projectedOrders.high}</strong>
						</p>
						{@render range(day.projectedOrders.low, day.projectedOrders.high, 0, ordersMax, "bg-chart-1/35", day.projectedOrders.mid, day.normalDowOrders)}
						<div class="flex flex-wrap gap-x-3 gap-y-0.5 @4xl:flex-col">
							<span>Esperado {day.projectedOrders.mid}</span>
							<span class="text-muted-foreground">Normal {day.normalDowOrders}</span>
							{#if day.weatherDeltaPct !== null}
								<span class="text-muted-foreground">Clima {day.weatherDeltaPct > 0 ? "+" : ""}{num.format(day.weatherDeltaPct)}%</span>
							{/if}
							{#if day.projectedRevenue}
								<span class="text-muted-foreground">
									Ingresos ${compact.format(day.projectedRevenue.low)} – ${compact.format(day.projectedRevenue.high)}
								</span>
							{/if}
						</div>
					{:else}
						<p class="text-muted-foreground">Sin días comparables</p>
					{/if}
				</div>

				<div class="text-xs @4xl:border-t @4xl:px-1.5 @4xl:py-3 {signals.length ? 'mt-2 border-t pt-2 @4xl:mt-0' : ''}">
					{#if signals.length}
						<ul class="flex flex-wrap gap-x-3 gap-y-1 @4xl:flex-col">
							{#each signals as signal (signal.category)}
								<li>
									<span class="font-medium">{signal.category}</span>
									<span aria-hidden="true">{signal.deltaPct > 0 ? "↑" : "↓"}</span>
									{signal.deltaPct > 0 ? "+" : ""}{Math.round(signal.deltaPct)}%
								</li>
							{/each}
						</ul>
					{:else}
						<span class="hidden text-muted-foreground @4xl:inline">{day.specialLabel || day.wmo === null ? "—" : "Sin cambios marcados"}</span>
					{/if}
				</div>
			</article>
		{/each}
	</div>

	<ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Referencias">
		<li class="flex items-center gap-1.5"><span class="h-2 w-4 rounded-full bg-chart-2"></span>Mínima a máxima</li>
		<li class="flex items-center gap-1.5"><span class="h-2 w-4 rounded-full bg-chart-1/35"></span>Rango de tickets</li>
		<li class="flex items-center gap-1.5"><span class="h-0.5 w-4 bg-chart-1"></span>Esperado</li>
		<li class="flex items-center gap-1.5"><span class="size-2 rounded-full bg-foreground"></span>Normal para ese día de la semana</li>
	</ul>
</div>
