<script lang="ts">
	import * as Card from "$lib/components/ui/card/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import WeekForecast, { CONFIDENCE } from "$lib/components/inteligencia/week-forecast.svelte";
	import HourLine from "$lib/components/inteligencia/hour-line.svelte";
	import BarList from "$lib/components/inteligencia/bar-list.svelte";
	import SnowflakeIcon from "@lucide/svelte/icons/snowflake";
	import CalendarIcon from "@lucide/svelte/icons/calendar";
	import CloudRainIcon from "@lucide/svelte/icons/cloud-rain";
	import PackageIcon from "@lucide/svelte/icons/package";
	import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
	import MoonIcon from "@lucide/svelte/icons/moon";
	import SunIcon from "@lucide/svelte/icons/sun";
	import { formatDate, formatMoney } from "$lib/format-price";
	import type { DrinkShiftItem, InvisibleCombo, ProductTimeLift, WeatherMatrixCell } from "$lib/commercial-model";

	let { data } = $props();

	const SEGMENTS = [
		{ id: "minorista", label: "Minorista" },
		{ id: "todo", label: "Todo" }
	] as const;
	const ALERT_ICONS = { hielo: SnowflakeIcon, feriado: CalendarIcon, clima: CloudRainIcon, stock: PackageIcon };
	const DOW = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
	const CONDITIONS = [
		{ id: "lluvia", title: "Con lluvia", base: "frente a horas sin lluvia" },
		{ id: "calor", title: "Con calor (25 °C o más)", base: "frente a horas de menos de 19 °C" }
	] as const;

	const num = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
	const signed = (n: number) => `${n > 0 ? "+" : ""}${num.format(n)}%`;
	const days = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;
	const formatArt = (iso: string) =>
		new Date(iso).toLocaleString("es-AR", {
			day: "2-digit",
			month: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
			timeZone: "America/Argentina/Buenos_Aires"
		});

	const comboHref = (combo: InvisibleCombo) =>
		`/catalogo/ofertas/nueva?combo=${combo.productIds.map((id) => `${id}:1`).join(",")}&nombre=${encodeURIComponent(combo.suggestedName)}`;

	const timeBars = (products: ProductTimeLift[]) =>
		products.map((p) => ({
			label: p.name,
			value: p.sharePct,
			display: `${num.format(p.sharePct)}%`,
			marker: p.baselinePct,
			note: `Promedio general ${num.format(p.baselinePct)}% · hora media ${p.avgHour}`
		}));

	const shiftBars = (items: DrinkShiftItem[]) =>
		items.map((s) => ({
			label: s.category,
			value: s.deltaPct,
			display: signed(s.deltaPct),
			note: `Presente en ${num.format(s.pct)}% de los tickets, frente a ${num.format(s.basePct)}%`
		}));

	const cellTint = ({ effectPct }: WeatherMatrixCell) =>
		effectPct === null || effectPct === 0 ? "bg-muted/40" : effectPct > 0 ? "bg-chart-1/10" : "bg-chart-2/10";
</script>

<svelte:head>
	<title>Inteligencia Comercial</title>
</svelte:head>

<PageHeader title="Inteligencia Comercial" description="Mar del Plata · pronóstico semanal, patrones y combos" class="mb-0">
	<nav class="flex rounded-lg border bg-muted/50 p-1" aria-label="Segmento de ventas">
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

{#snippet heading(id: string, title: string, description: string)}
	<div>
		<h2 {id} class="text-lg font-bold">{title}</h2>
		<p class="text-sm text-muted-foreground">{description}</p>
	</div>
{/snippet}

{#snippet timeCard(title: string, Icon: typeof MoonIcon, products: ProductTimeLift[])}
	<Card.Root>
		<Card.Header>
			<Card.Title class="flex items-center gap-2"><Icon class="size-4 text-muted-foreground" aria-hidden="true" />{title}</Card.Title>
			<Card.Description>Porcentaje de sus ventas en esa franja. La marca vertical es el promedio general.</Card.Description>
		</Card.Header>
		<Card.Content>
			{#if products.length}
				<BarList label={title} items={timeBars(products)} max={100} />
			{:else}
				<p class="text-sm text-muted-foreground">Ningún producto se destaca en esta franja todavía.</p>
			{/if}
		</Card.Content>
	</Card.Root>
{/snippet}

{#await data.insights}
	<div class="space-y-6" role="status">
		<span class="sr-only">Calculando indicadores…</span>
		<div class="h-12 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></div>
		<div class="grid gap-3 md:grid-cols-3">
			{#each { length: 3 } as _, i (i)}
				<div class="h-36 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></div>
			{/each}
		</div>
		<div class="h-96 animate-pulse rounded-xl bg-muted motion-reduce:animate-none"></div>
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
		{@const { alerts, week, combos, patterns, weatherInsights, weather, weatherModel, historyRange } = res.data}
		<div class="min-w-0 space-y-8">
			<div class="space-y-2">
				{#if weather.status !== "ok"}
					<p class="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-900">
						<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
						{#if weather.status === "stale" && weather.fetchedAt}
							Pronóstico desactualizado — último dato del {formatArt(weather.fetchedAt)}
						{:else}
							Sin pronóstico ahora — mostrando línea base histórica
						{/if}
					</p>
				{/if}
				<div class="rounded-lg border bg-card p-3 text-xs text-muted-foreground">
					<p>
						{#if historyRange.from && historyRange.to}
							Datos del <strong class="text-foreground">{formatDate(historyRange.from, "UTC")}</strong> al
							<strong class="text-foreground">{formatDate(historyRange.to, "UTC")}</strong> ·
							<strong class="text-foreground">{days(historyRange.cleanDays)} {historyRange.cleanDays === 1 ? "limpio" : "limpios"}</strong>
							de {historyRange.totalDays} (sin fechas especiales ni carga parcial)
						{:else}
							Todavía no hay ventas registradas para este segmento
						{/if}
						{#if weather.status === "ok" && weather.fetchedAt}
							· Clima actualizado el {formatArt(weather.fetchedAt)}
						{/if}
					</p>
					{#if !weatherModel.active}
						<p class="mt-1">Proyección sin ajuste por clima: {weatherModel.reason}</p>
					{/if}
				</div>
			</div>

			<section aria-labelledby="alertas" class="space-y-3">
				{@render heading("alertas", "Qué hacer esta semana", "Acciones sugeridas según el pronóstico y el calendario.")}
				<div class="grid gap-3 md:grid-cols-3">
					{#each alerts as alert, i (i)}
						{@const Icon = ALERT_ICONS[alert.kind]}
						<Card.Root class="px-4">
							<div class="flex items-center justify-between gap-2">
								<Icon class="size-5 text-muted-foreground" aria-hidden="true" />
								<Badge class={CONFIDENCE[alert.confidence].class}>{CONFIDENCE[alert.confidence].label}</Badge>
							</div>
							<div class="flex-1">
								<h3 class="font-semibold">{alert.title}</h3>
								<p class="mt-1 text-muted-foreground">{alert.reason}</p>
							</div>
							<Button href={alert.ctaHref} variant="outline" size="sm" class="self-start">{alert.ctaLabel}</Button>
						</Card.Root>
					{:else}
						<p class="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground md:col-span-3">
							Sin alertas para los próximos 7 días.
						</p>
					{/each}
				</div>
			</section>

			<section aria-labelledby="semana" class="space-y-3">
				{@render heading("semana", "Próximos 7 días en Mar del Plata", "Clima y tickets esperados frente a un día normal.")}
				<Card.Root class="px-4"><WeekForecast {week} /></Card.Root>
			</section>

			<section aria-labelledby="combos" class="space-y-3">
				{@render heading("combos", "Combos invisibles para armar", "Productos que los clientes minoristas ya llevan juntos y todavía no son una oferta.")}
				<ul class="divide-y rounded-xl border bg-card">
					{#each combos as combo (combo.productIds.join())}
						<li class="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
							<p class="min-w-0 flex-1 text-sm font-medium break-words">{combo.names.join(" + ")}</p>
							<dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-sm tabular-nums sm:grid-cols-4 lg:w-104 lg:shrink-0">
								<div><dt class="text-xs text-muted-foreground">Tickets juntos</dt><dd class="font-semibold">{combo.orders}</dd></div>
								<div><dt class="text-xs text-muted-foreground">Días distintos</dt><dd class="font-semibold">{combo.distinctDays}</dd></div>
								<div><dt class="text-xs text-muted-foreground">Afinidad</dt><dd class="font-semibold">{num.format(combo.lift)}x</dd></div>
								<div><dt class="text-xs text-muted-foreground">Confianza</dt><dd class="font-semibold">{num.format(combo.confidencePct)}%</dd></div>
							</dl>
							<div class="lg:w-48 lg:shrink-0">
								{#if combo.isCounterPrompt}
									<Badge variant="secondary">Sugerencia en caja</Badge>
									{#if combo.promptNote}<p class="mt-1 text-xs text-muted-foreground">{combo.promptNote}</p>{/if}
								{:else}
									<Button href={comboHref(combo)} size="sm" data-sveltekit-preload-data="off">Crear combo</Button>
								{/if}
							</div>
						</li>
					{:else}
						<li class="p-6 text-center text-sm text-muted-foreground">Todavía no hay combinaciones con suficientes tickets.</li>
					{/each}
				</ul>
				<p class="text-xs text-muted-foreground">
					Afinidad: cuántas veces más se compran juntos que por azar. Confianza: qué porcentaje de los tickets con uno de los productos incluye también el resto.
				</p>
			</section>

			<section aria-labelledby="patrones" class="space-y-3">
				{@render heading("patrones", "Patrones por día y horario", "Calculados solo con días limpios.")}
				<div class="grid gap-4 lg:grid-cols-2">
					<Card.Root>
						<Card.Header>
							<Card.Title>Tickets por día de la semana</Card.Title>
							<Card.Description>Mediana de tickets diarios.</Card.Description>
						</Card.Header>
						<Card.Content>
							<BarList
								label="Mediana de tickets por día de la semana"
								items={[1, 2, 3, 4, 5, 6, 0].map((dow) => {
									const d = patterns.dow[dow];
									return {
										label: DOW[dow],
										value: d.days ? d.medianOrders : null,
										display: d.days ? num.format(d.medianOrders) : "Sin datos",
										note: d.days ? `${days(d.days)} · facturación mediana ${formatMoney(Math.round(d.medianRevenue)).replace(/,00$/, "")}` : undefined
									};
								})}
							/>
						</Card.Content>
					</Card.Root>
					<Card.Root class="min-w-0">
						<Card.Header>
							<Card.Title>Reloj de la sed</Card.Title>
							<Card.Description>Tickets promedio por hora, de 9 a 23 h.</Card.Description>
						</Card.Header>
						<Card.Content><HourLine hours={patterns.hours} /></Card.Content>
					</Card.Root>
					{@render timeCard("Productos nocturnos (≥19 h)", MoonIcon, patterns.vampire)}
					{@render timeCard("Productos diurnos (<15 h)", SunIcon, patterns.early)}
				</div>
			</section>

			<section aria-labelledby="clima" class="space-y-3">
				{@render heading("clima", "Clima histórico y ventas", "Lo observado hasta ahora; no implica causa.")}
				<div class="grid gap-4 lg:grid-cols-2">
					<Card.Root>
						<Card.Header>
							<Card.Title>Calor × Viento</Card.Title>
							<Card.Description>Diferencia de tickets frente a lo esperado para ese horario. Calor: 22 °C o más. Viento: 18 km/h o más.</Card.Description>
						</Card.Header>
						<Card.Content class="grid grid-cols-2 gap-2 tabular-nums">
							{#each weatherInsights.matrix as cell (cell.label)}
								<div class="rounded-lg p-3 {cellTint(cell)}">
									<p class="text-xs font-medium">{cell.label}</p>
									{#if cell.effectPct === null}
										<p class="my-1 text-sm font-medium text-muted-foreground">Pocos datos ({days(cell.days)})</p>
									{:else}
										<p class="my-1 text-2xl font-bold">{signed(cell.effectPct)}</p>
									{/if}
									<p class="text-xs text-muted-foreground">
										{#if cell.effectPct !== null}{days(cell.days)} ·{" "}{/if}{num.format(cell.ordersPerHour)} órd/h
									</p>
								</div>
							{/each}
						</Card.Content>
					</Card.Root>
					<Card.Root>
						<Card.Header>
							<Card.Title>Cambio de consumo con lluvia y calor</Card.Title>
							<Card.Description>Variación relativa de los tickets que incluyen cada categoría.</Card.Description>
						</Card.Header>
						<Card.Content class="space-y-6">
							{#each CONDITIONS as condition (condition.id)}
								{@const items = weatherInsights.drinkShift.filter((s) => s.condition === condition.id)}
								<div>
									<h3 class="text-sm font-semibold">{condition.title}</h3>
									{#if items.length}
										<p class="mb-3 text-xs text-muted-foreground">Observado en {days(items[0].days)}, {condition.base}</p>
										<BarList label={condition.title} items={shiftBars(items)} diverging />
									{:else}
										<p class="text-xs text-muted-foreground">Todavía no hay datos suficientes.</p>
									{/if}
								</div>
							{/each}
						</Card.Content>
					</Card.Root>
				</div>
			</section>

			<footer class="border-t pt-4 text-xs text-muted-foreground">
				<a href="https://open-meteo.com/" target="_blank" rel="noreferrer" class="underline-offset-4 hover:underline">{weather.attribution}</a>
			</footer>
		</div>
	{/if}
{/await}
