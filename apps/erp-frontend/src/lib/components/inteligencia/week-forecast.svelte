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
	import WindIcon from "@lucide/svelte/icons/wind";
	import type { DayProjection } from "$lib/commercial-model";

	let { week }: { week: DayProjection[] } = $props();

	const DOW_SHORT = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
	const DOW_FULL = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

	const maxMid = $derived(Math.max(1, ...week.map((d) => d.projectedOrders?.mid ?? 0)));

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

	/** Only call out "más" / "menos" when the weather shift is noticeable (>= 8%). */
	function paceOf(day: DayProjection): "mas" | "menos" | "normal" {
		if (day.weatherDeltaPct === null) return "normal";
		if (day.weatherDeltaPct >= 8) return "mas";
		if (day.weatherDeltaPct <= -8) return "menos";
		return "normal";
	}

	const headline = $derived.by(() => {
		const normalDays = week.filter((d) => !d.specialLabel && d.projectedOrders);
		if (!normalDays.length) return "Semana con fechas especiales o sin historial comparable";
		const boosted = [...normalDays]
			.filter((d) => paceOf(d) === "mas")
			.sort((a, b) => (b.weatherDeltaPct ?? 0) - (a.weatherDeltaPct ?? 0))[0];
		if (boosted) {
			const tempNote = boosted.tmax !== null ? ` de ${Math.round(boosted.tmax)}°` : "";
			return `El ${DOW_FULL[boosted.dow]}${tempNote} viene más movido que un ${DOW_FULL[boosted.dow]} común`;
		}
		const slowed = [...normalDays]
			.filter((d) => paceOf(d) === "menos")
			.sort((a, b) => (a.weatherDeltaPct ?? 0) - (b.weatherDeltaPct ?? 0))[0];
		if (slowed) {
			return `El ${DOW_FULL[slowed.dow]} viene más tranquilo que un ${DOW_FULL[slowed.dow]} común`;
		}
		const busiest = [...normalDays].sort((a, b) => (b.projectedOrders?.mid ?? 0) - (a.projectedOrders?.mid ?? 0))[0];
		return `Semana parecida a lo normal; el ${DOW_FULL[busiest.dow]} es el día con más movimiento`;
	});
</script>

<div class="space-y-3 tabular-nums">
	<div>
		<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Próximos 7 días en Mar del Plata</p>
		<h2 class="mt-0.5 text-lg font-bold">{headline}</h2>
	</div>

	<ul class="divide-y" aria-label="Pronóstico y movimiento esperado para los próximos 7 días">
		{#each week as day (day.date)}
			{@const pace = paceOf(day)}
			{@const wx = day.wmo !== null ? weatherOf(day.wmo) : null}
			{@const isWindy = (day.windMax ?? 0) >= 24}
			{@const isRainy = (day.rainMm ?? 0) >= 2}
			<li
				class="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[5.5rem_6.75rem_minmax(0,1fr)_14.5rem] sm:items-center sm:gap-3 {day.specialLabel ? '-mx-3 rounded-lg bg-amber-50/70 px-3' : ''}"
			>
				<!-- Día -->
				<div class="flex items-center justify-between sm:block">
					<span class="text-sm font-bold">{DOW_SHORT[day.dow]} {day.date.slice(8)}/{day.date.slice(5, 7)}</span>
					{#if wx && day.tmax !== null}
						<span class="flex items-center gap-1 text-sm sm:hidden">
							<wx.icon class="size-4 text-muted-foreground" aria-hidden="true" />
							<strong>{Math.round(day.tmax)}°</strong>
							{#if isRainy}
								<span class="text-xs text-muted-foreground">· {Math.round(day.rainMm!)} mm</span>
							{:else if isWindy}
								<span class="text-xs text-muted-foreground">· viento</span>
							{/if}
						</span>
					{/if}
				</div>

				<!-- Clima (desktop) -->
				<div class="hidden items-center gap-1.5 text-sm sm:flex">
					{#if wx && day.tmax !== null}
						<wx.icon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
						<div>
							<span class="font-bold">{Math.round(day.tmax)}°</span>
							{#if day.tmin !== null}
								<span class="text-xs text-muted-foreground">/{Math.round(day.tmin)}°</span>
							{/if}
							{#if isRainy}
								<span class="block text-[11px] text-muted-foreground">Lluvia {Math.round(day.rainMm!)} mm</span>
							{:else if isWindy}
								<span class="flex items-center gap-0.5 text-[11px] text-muted-foreground">
									<WindIcon class="size-3" aria-hidden="true" />{Math.round(day.windMax!)} km/h
								</span>
							{/if}
						</div>
					{:else}
						<span class="text-xs text-muted-foreground">Sin clima</span>
					{/if}
				</div>

				<!-- Una sola barra o aviso de fecha especial -->
				{#if day.specialLabel}
					<div class="flex items-center">
						<Badge variant="outline" class="border-amber-300 bg-amber-100/80 text-amber-950">{day.specialLabel}</Badge>
					</div>
					<p class="text-xs font-medium text-amber-900">
						No se compara con un {DOW_FULL[day.dow]} común.
					</p>
				{:else if day.projectedOrders}
					<div class="h-3.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
						<div
							class="h-full rounded-full {pace === 'mas' ? 'bg-chart-2' : 'bg-chart-1'}"
							style:width="{Math.max(8, Math.round((day.projectedOrders.mid / maxMid) * 100))}%"
						></div>
					</div>
					<div class="text-xs leading-snug">
						<p class="text-sm font-bold text-foreground">
							Unas {day.projectedOrders.mid} ventas
							{#if pace === "mas"}
								<span class="font-semibold text-chart-2">· Más movimiento</span>
							{:else if pace === "menos"}
								<span class="font-semibold text-muted-foreground">· Menos movimiento</span>
							{/if}
						</p>
						<p class="text-muted-foreground">
							{#if pace === "normal"}
								Parecido a un {DOW_FULL[day.dow]} normal ({day.normalDowOrders})
							{:else}
								Un {DOW_FULL[day.dow]} normal son {day.normalDowOrders}
							{/if}
							{#if day.confidence === "baja"}
								· poco seguro
							{/if}
						</p>
					</div>
				{:else}
					<div class="hidden sm:block"></div>
					<p class="text-xs text-muted-foreground">Todavía no hay días comparables.</p>
				{/if}
			</li>
		{/each}
	</ul>
</div>
