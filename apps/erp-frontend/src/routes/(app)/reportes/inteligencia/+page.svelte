<script lang="ts">
	import * as Card from "$lib/components/ui/card/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import WeekForecast from "$lib/components/inteligencia/week-forecast.svelte";
	import HourLine from "$lib/components/inteligencia/hour-line.svelte";
	import BusinessHealthView from "$lib/components/inteligencia/business-health.svelte";
	import SnowflakeIcon from "@lucide/svelte/icons/snowflake";
	import CalendarIcon from "@lucide/svelte/icons/calendar";
	import CloudRainIcon from "@lucide/svelte/icons/cloud-rain";
	import PackageIcon from "@lucide/svelte/icons/package";
	import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
	import { formatDate } from "$lib/format-price";
	import type { DrinkShiftItem, ProductTimeLift } from "$lib/commercial-model";

	let { data } = $props();

	const SEGMENTS = [
		{ id: "minorista", label: "Mostrador" },
		{ id: "todo", label: "Todo" }
	] as const;

	const ALERT_ICONS = { hielo: SnowflakeIcon, feriado: CalendarIcon, clima: CloudRainIcon, stock: PackageIcon };

	const days = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;
	const outOf10 = (pct: number) => Math.max(1, Math.min(10, Math.round(pct / 10)));
	const formatArt = (iso: string) =>
		new Date(iso).toLocaleString("es-AR", {
			day: "2-digit",
			month: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
			timeZone: "America/Argentina/Buenos_Aires"
		});

	function shortTimeList(products: ProductTimeLift[]): string {
		return products
			.slice(0, 3)
			.map((p) => `${p.name} (${outOf10(p.sharePct)} de cada 10)`)
			.join(", ");
	}

	function rainTopItems(shift: DrinkShiftItem[]): DrinkShiftItem[] {
		return shift
			.filter((s) => s.condition === "lluvia" && s.days >= 3 && Math.abs(s.pct - s.basePct) >= 3)
			.sort((a, b) => Math.abs(b.pct - b.basePct) - Math.abs(a.pct - a.basePct))
			.slice(0, 3);
	}

	function rainHeadline(items: DrinkShiftItem[]): string {
		const up = items.find((s) => s.pct > s.basePct);
		const down = items.find((s) => s.pct < s.basePct);
		if (up && down) return `Cuando llueve, sube ${up.category.toLowerCase()} y baja ${down.category.toLowerCase()}`;
		if (up) return `Cuando llueve, más clientes llevan ${up.category.toLowerCase()}`;
		if (down) return `Cuando llueve, menos clientes llevan ${down.category.toLowerCase()}`;
		return "Qué cambia cuando llueve";
	}
</script>

<svelte:head>
	<title>Inteligencia Comercial</title>
</svelte:head>

<PageHeader title="Inteligencia Comercial" description="Mar del Plata · pronóstico semanal y salud del negocio" class="mb-0">
	<nav class="flex rounded-lg border bg-muted/50 p-1" aria-label="Tipo de ventas para el pronóstico">
		{#each SEGMENTS as segment (segment.id)}
			<Button
				href="/reportes/inteligencia?segmento={segment.id}"
				size="sm"
				variant={data.segment === segment.id ? "default" : "ghost"}
				aria-current={data.segment === segment.id ? "page" : undefined}
				data-sveltekit-noscroll
			>
				{segment.label}
			</Button>
		{/each}
	</nav>
</PageHeader>

{#await data.insights}
	<div class="space-y-6" role="status">
		<span class="sr-only">Cargando pronóstico y salud del negocio…</span>
		<div class="grid gap-3 md:grid-cols-3">
			{#each { length: 3 } as _, i (i)}
				<div class="h-32 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></div>
			{/each}
		</div>
		<div class="h-80 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></div>
		<div class="h-64 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></div>
	</div>
{:then res}
	{#if !res.ok}
		<Card.Root role="alert" class="items-center px-4 py-10 text-center">
			<TriangleAlertIcon class="size-8 text-amber-600" aria-hidden="true" />
			<p class="max-w-md font-medium">{res.error}</p>
			<Button href="/reportes/inteligencia?segmento={data.segment}" variant="outline" data-sveltekit-reload>Reintentar</Button>
		</Card.Root>
	{:else}
		{@const { alerts, week, health, patterns, weatherInsights, weather, weatherModel, historyRange } = res.data}
		{@const rainItems = rainTopItems(weatherInsights.drinkShift)}
		{@const rainMax = Math.max(10, ...rainItems.flatMap((s) => [s.basePct, s.pct]))}
		<div class="min-w-0 space-y-8">
			{#if weather.status !== "ok"}
				<p class="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900">
					<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
					{#if weather.status === "stale" && weather.fetchedAt}
						Pronóstico desactualizado (último dato del {formatArt(weather.fetchedAt)}).
					{:else}
						Sin pronóstico del clima ahora — mostramos solo el movimiento habitual por día.
					{/if}
				</p>
			{/if}

			<!-- BLOQUE 1: ESTA SEMANA (para decidir en 10 segundos) -->
			<section aria-labelledby="esta-semana" class="space-y-4">
				<div>
					<h2 id="esta-semana" class="text-lg font-bold">Esta semana en el local</h2>
					<p class="text-sm text-muted-foreground">Qué conviene tener en cuenta antes de pedir mercadería o producir hielo.</p>
				</div>

				{#if alerts.length}
					<div class="grid gap-3 md:grid-cols-3">
						{#each alerts as alert, i (i)}
							{@const Icon = ALERT_ICONS[alert.kind]}
							<Card.Root class="flex flex-col justify-between gap-3 px-4 py-4">
								<div class="space-y-1.5">
									<div class="flex items-center gap-2">
										<Icon class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
										<h3 class="text-sm font-bold">{alert.title}</h3>
									</div>
									<p class="text-sm text-muted-foreground">{alert.reason}</p>
									{#if alert.confidence === "baja"}
										<p class="text-xs text-muted-foreground">Ojo: todavía hay pocos días registrados.</p>
									{/if}
								</div>
								<Button href={alert.ctaHref} variant="outline" size="sm" class="self-start">{alert.ctaLabel}</Button>
							</Card.Root>
						{/each}
					</div>
				{/if}

				<Card.Root class="px-4 py-5">
					<WeekForecast {week} />
				</Card.Root>
			</section>

			<!-- BLOQUE 2: SALUD DEL NEGOCIO (4 MÉTRICAS ACCIONABLES) -->
			<section aria-labelledby="salud" class="space-y-4">
				<div>
					<h2 id="salud" class="text-lg font-bold">Salud del negocio</h2>
					<p class="text-sm text-muted-foreground">Cuánto queda limpio, dónde faltan costos o márgenes, qué rubros rinden más y cómo cierran las cajas.</p>
				</div>
				<BusinessHealthView {health} />
			</section>

			<!-- BLOQUE 3: HORARIOS Y LLUVIA -->
			<section aria-labelledby="patrones" class="space-y-4">
				<div>
					<h2 id="patrones" class="text-lg font-bold">Horarios y efecto de la lluvia</h2>
					<p class="text-sm text-muted-foreground">Cuándo entra más gente al local y cómo cambia lo que llevan los días lluviosos.</p>
				</div>

				<div class="grid gap-4 lg:grid-cols-2">
					<Card.Root class="flex flex-col justify-between px-4 py-5">
						<HourLine hours={patterns.hours} />
						{#if patterns.vampire.length || patterns.early.length}
							<div class="mt-4 space-y-1.5 border-t pt-3 text-xs text-muted-foreground">
								{#if patterns.vampire.length}
									<p><strong class="text-foreground">Desde las 19 h sale más:</strong> {shortTimeList(patterns.vampire)}.</p>
								{/if}
								{#if patterns.early.length}
									<p><strong class="text-foreground">Antes de las 15 h sale más:</strong> {shortTimeList(patterns.early)}.</p>
								{/if}
							</div>
						{/if}
					</Card.Root>

					<Card.Root class="flex flex-col justify-between px-4 py-5 tabular-nums">
						<div class="space-y-4">
							<div>
								<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Clima y compras</p>
								<h3 class="mt-0.5 text-base font-bold">{rainHeadline(rainItems)}</h3>
							</div>

							{#if rainItems.length}
								<div class="space-y-4">
									{#each rainItems as item (item.category)}
										{@const rose = item.pct > item.basePct}
										<div class="space-y-1.5">
											<p class="text-sm font-semibold">{item.category}</p>
											<div class="grid grid-cols-[4.75rem_minmax(0,1fr)_7.5rem] items-center gap-2 text-xs">
												<span class="text-muted-foreground">Sin lluvia</span>
												<div class="h-3 overflow-hidden rounded bg-muted" aria-hidden="true">
													<div class="h-full rounded bg-muted-foreground/45" style:width="{Math.max(4, Math.round((item.basePct / rainMax) * 100))}%"></div>
												</div>
												<span class="text-right font-medium text-muted-foreground">{Math.round(item.basePct)} de cada 100</span>
											</div>
											<div class="grid grid-cols-[4.75rem_minmax(0,1fr)_7.5rem] items-center gap-2 text-xs">
												<span class="font-medium">Con lluvia</span>
												<div class="h-3 overflow-hidden rounded bg-muted" aria-hidden="true">
													<div class="h-full rounded {rose ? 'bg-chart-1' : 'bg-chart-2'}" style:width="{Math.max(4, Math.round((item.pct / rainMax) * 100))}%"></div>
												</div>
												<span class="text-right font-bold">{Math.round(item.pct)} de cada 100</span>
											</div>
										</div>
									{/each}
								</div>
							{:else}
								<p class="py-4 text-sm text-muted-foreground">
									Todavía hubo pocos días de lluvia como para ver una diferencia clara en lo que se vende.
								</p>
							{/if}
						</div>

						{#if rainItems.length}
							<p class="mt-4 border-t pt-3 text-xs text-muted-foreground">
								Sobre cada 100 ventas, cuántas incluyen esa categoría. Observado en {days(rainItems[0].days)} con lluvia.
							</p>
						{/if}
					</Card.Root>
				</div>
			</section>

			<!-- PIE ÚNICO PLEGABLE (SOLO TEXTO) -->
			<details class="rounded-lg border bg-card px-4 py-3 text-xs text-muted-foreground">
				<summary class="cursor-pointer font-medium text-foreground">Cómo se calculan estos números</summary>
				<div class="mt-2 space-y-1">
					{#if historyRange.from && historyRange.to}
						<p>
							Pronóstico y patrones: {days(historyRange.cleanDays)} normales entre el {formatDate(historyRange.from, "UTC")} y el
							{formatDate(historyRange.to, "UTC")} (sin feriados ni días de carga parcial). Salud del negocio: todo el negocio en los últimos {health.windowDays} días.
						</p>
					{/if}
					<p>
						{weatherModel.active
							? "El pronóstico ajusta el movimiento esperado según el clima de Mar del Plata porque mejoró el historial reciente."
							: `Por ahora no se ajusta la cantidad por clima: ${weatherModel.reason}`}
						{#if weather.status === "ok" && weather.fetchedAt}
							Última actualización del clima: {formatArt(weather.fetchedAt)}.
						{/if}
					</p>
					<p>
						<a href="https://open-meteo.com/" target="_blank" rel="noreferrer" class="underline-offset-4 hover:underline">{weather.attribution}</a>
					</p>
				</div>
			</details>
		</div>
	{/if}
{/await}
