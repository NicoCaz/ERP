<script lang="ts">
	import * as Card from "$lib/components/ui/card/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { formatMoney } from "$lib/format-price";
	import type { BusinessHealth } from "$lib/commercial-model";

	let { health }: { health: BusinessHealth } = $props();

	const money0 = (n: number) => formatMoney(Math.round(n)).replace(/,00$/, "");
	const compactMoney = (n: number) => {
		const abs = Math.abs(n);
		const sign = n < 0 ? "-" : "";
		if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1).replace(".", ",")}M`;
		if (abs >= 100_000) return `${sign}$${Math.round(abs / 1_000)}k`;
		return money0(n);
	};

	const { pulse, leaks, categories, cash } = $derived(health);
	const maxCatProfit = $derived(Math.max(1, ...categories.map((c) => Math.max(0, c.grossProfit))));

	const leaksHeadline = $derived.by(() => {
		if (leaks.totalRevenue <= 0) return "Todavía no hay ventas registradas en los últimos 30 días";
		if (leaks.blindSharePct <= 10) return `Buen control: el ${Math.round(leaks.knownSharePct)}% de tus ventas tiene costo real`;
		return `El ${Math.round(leaks.blindSharePct)}% de tu facturación (${compactMoney(leaks.blindRevenue)}) se vendió sin saber si ganás o perdés`;
	});

	const categoryHeadline = $derived.by(() => {
		if (!categories.length) return "Qué categorías te dejan la plata";
		const top = categories[0];
		const tight = categories.find((c) => c.category !== top.category && c.revenue >= top.revenue * 0.45 && (c.marginPct ?? 100) < 14);
		if (tight) {
			return `${top.category} deja más ganancia (${compactMoney(top.grossProfit)}); ${tight.category} mueve mucho pero deja poco margen (${Math.round(tight.marginPct ?? 0)}%)`;
		}
		return `${top.category} es la categoría que más ganancia real deja (${compactMoney(top.grossProfit)})`;
	});

	const cashHeadline = $derived.by(() => {
		if (cash.totalTurns === 0) return "Sin cierres de caja registrados en los últimos 30 días";
		if (Math.abs(cash.netDiff) < 1) return `En ${cash.totalTurns} cierres de caja el saldo acumulado cerró cuadrado`;
		if (cash.netDiff < 0) return `En ${cash.totalTurns} cierres acumulaste un faltante neto de ${money0(Math.abs(cash.netDiff))}`;
		return `En ${cash.totalTurns} cierres acumulaste un sobrante neto de ${money0(cash.netDiff)}`;
	});
</script>

<div class="space-y-4 tabular-nums">
	<!-- 1. PULSO Y RESULTADO OPERATIVO -->
	<div class="grid gap-4 lg:grid-cols-2">
		<Card.Root class="flex flex-col justify-between gap-4 px-4 py-5">
			<div>
				<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Últimos 7 días completos vs los 7 anteriores</p>
				<h3 class="mt-0.5 text-base font-bold">
					{#if pulse.revenueDeltaPct === null}
						Facturaste {compactMoney(pulse.last7d.revenue)} en {pulse.last7d.orders} ventas
					{:else if pulse.revenueDeltaPct >= 5}
						Subió la facturación un +{Math.round(pulse.revenueDeltaPct)}% esta semana
					{:else if pulse.revenueDeltaPct <= -5}
						Bajó la facturación un {Math.round(pulse.revenueDeltaPct)}% esta semana
					{:else}
						Facturación pareja frente a la semana anterior
					{/if}
				</h3>
			</div>

			<div class="grid grid-cols-2 gap-3 text-sm">
				<div class="rounded-lg bg-muted/40 p-3">
					<p class="text-xs text-muted-foreground">Últimos 7 días</p>
					<p class="mt-0.5 text-xl font-bold">{compactMoney(pulse.last7d.revenue)}</p>
					<p class="text-xs text-muted-foreground">{pulse.last7d.orders} ventas</p>
				</div>
				<div class="rounded-lg bg-muted/40 p-3">
					<p class="text-xs text-muted-foreground">7 días anteriores</p>
					<p class="mt-0.5 text-xl font-bold text-muted-foreground">{compactMoney(pulse.prev7d.revenue)}</p>
					<p class="text-xs text-muted-foreground">{pulse.prev7d.orders} ventas</p>
				</div>
			</div>

			{#if pulse.last7d.revenue > 0}
				<div class="space-y-1.5">
					<div class="flex justify-between text-xs">
						<span><strong>Mostrador:</strong> {Math.round(pulse.retailSharePct)}% ({compactMoney(pulse.last7d.retailRevenue)})</span>
						<span><strong>Mayorista:</strong> {Math.round(pulse.wholesaleSharePct)}% ({compactMoney(pulse.last7d.wholesaleRevenue)})</span>
					</div>
					<div class="flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden="true">
						<div class="bg-chart-1" style:width="{pulse.retailSharePct}%"></div>
						<div class="bg-foreground/70" style:width="{pulse.wholesaleSharePct}%"></div>
					</div>
				</div>
			{/if}
		</Card.Root>

		<Card.Root class="flex flex-col justify-between gap-4 px-4 py-5">
			<div>
				<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Últimos 30 días · todo el negocio</p>
				<h3 class="mt-0.5 text-base font-bold">¿Cuánto quedó limpio después de gastos?</h3>
			</div>

			<dl class="space-y-2 text-sm">
				<div class="flex items-baseline justify-between gap-2">
					<dt class="text-muted-foreground">Total facturado</dt>
					<dd class="font-semibold">{money0(pulse.month30d.revenue)}</dd>
				</div>
				<div class="flex items-baseline justify-between gap-2">
					<dt class="text-muted-foreground">
						Ganancia bruta conocida
						{#if pulse.month30d.knownMarginPct !== null}
							<span class="text-xs">({pulse.month30d.knownMarginPct}% de margen)</span>
						{/if}
					</dt>
					<dd class="font-semibold text-emerald-700">+{money0(pulse.month30d.knownGrossProfit)}</dd>
				</div>
				<div class="flex items-baseline justify-between gap-2">
					<dt class="text-muted-foreground">
						Gastos operativos cargados <span class="text-xs">(sin proveedores)</span>
					</dt>
					<dd class="font-semibold text-rose-700">-{money0(pulse.month30d.operatingExpenses)}</dd>
				</div>
				<div class="flex items-baseline justify-between gap-2 border-t pt-2">
					<dt class="font-bold">Resultado operativo (sobre ventas con costo)</dt>
					<dd class="text-lg font-extrabold {pulse.month30d.estimatedNetOperating >= 0 ? 'text-emerald-700' : 'text-rose-700'}">
						{pulse.month30d.estimatedNetOperating >= 0 ? "+" : ""}{money0(pulse.month30d.estimatedNetOperating)}
					</dd>
				</div>
			</dl>

			<div class="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
				<span>
					{#if leaks.blindSharePct > 10}
						Falta cargar costo al {Math.round(leaks.blindSharePct)}% de la facturación para ver la ganancia completa.
					{:else}
						Los pagos a proveedores ({compactMoney(pulse.month30d.supplierExpenses)}) no se restan acá porque ya van en el costo del producto.
					{/if}
				</span>
				<Button href="/gastos" variant="outline" size="sm">Ver gastos</Button>
			</div>
		</Card.Root>
	</div>

	<!-- 2. FUGAS DE MARGEN Y VENTAS A CIEGAS -->
	<Card.Root class="space-y-4 px-4 py-5">
		<div>
			<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Control de costos y precios · últimos 30 días</p>
			<h3 class="mt-0.5 text-base font-bold">{leaksHeadline}</h3>
		</div>

		{#if leaks.totalRevenue > 0}
			<div class="space-y-2">
				<div class="flex h-3.5 overflow-hidden rounded-full bg-muted" role="img" aria-label="Con costo {Math.round(leaks.knownSharePct)}%, sin costo {Math.round(leaks.zeroCostSharePct)}%, Monto Ajuste {Math.round(leaks.ajusteSharePct)}%">
					<div class="bg-chart-1" style:width="{leaks.knownSharePct}%"></div>
					<div class="bg-chart-2" style:width="{leaks.zeroCostSharePct}%"></div>
					<div class="bg-muted-foreground/45" style:width="{leaks.ajusteSharePct}%"></div>
				</div>
				<div class="flex flex-wrap gap-x-5 gap-y-1 text-xs">
					<span class="flex items-center gap-1.5">
						<span class="size-2.5 rounded-full bg-chart-1"></span>
						<strong>Con costo real:</strong> {Math.round(leaks.knownSharePct)}% ({compactMoney(leaks.knownCostRevenue)})
					</span>
					<span class="flex items-center gap-1.5">
						<span class="size-2.5 rounded-full bg-chart-2"></span>
						<strong>Sin costo cargado:</strong> {Math.round(leaks.zeroCostSharePct)}% ({compactMoney(leaks.zeroCostRevenue)})
					</span>
					<span class="flex items-center gap-1.5">
						<span class="size-2.5 rounded-full bg-muted-foreground/45"></span>
						<strong>Monto Ajuste (a mano):</strong> {Math.round(leaks.ajusteSharePct)}% ({compactMoney(leaks.ajusteRevenue)})
					</span>
				</div>
			</div>
		{/if}

		<div class="grid gap-4 border-t pt-4 lg:grid-cols-2">
			<!-- Top 5 sin costo actual -->
			<div class="space-y-2">
				<h4 class="text-sm font-bold">Más vendidos hoy sin costo cargado</h4>
				{#if leaks.zeroCostProducts.length}
					<ul class="divide-y">
						{#each leaks.zeroCostProducts as p (p.productId)}
							<li class="flex items-center justify-between gap-2 py-2 text-sm">
								<div class="min-w-0">
									<p class="truncate font-medium">{p.name}</p>
									<p class="text-xs text-muted-foreground">Vendió {money0(p.revenue)} ({p.units} u.) sin costo</p>
								</div>
								<Button href="/catalogo/productos/{p.productId}" variant="outline" size="sm" class="shrink-0">Cargar costo</Button>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-xs text-muted-foreground">Todos tus productos más vendidos tienen costo cargado.</p>
				{/if}
			</div>

			<!-- Top 5 pérdida / margen bajo -->
			<div class="space-y-2">
				<h4 class="text-sm font-bold">Vendidos a pérdida o con margen menor al 10%</h4>
				{#if leaks.lowMarginProducts.length}
					<ul class="divide-y">
						{#each leaks.lowMarginProducts as p (p.productId)}
							<li class="flex items-center justify-between gap-2 py-2 text-sm">
								<div class="min-w-0">
									<div class="flex items-center gap-1.5">
										<p class="truncate font-medium">{p.name}</p>
										<Badge class={p.marginPct < 0 ? "border-rose-200 bg-rose-100 text-rose-800" : "border-amber-200 bg-amber-100 text-amber-900"}>
											{p.marginPct < 0 ? `Pérdida ${p.marginPct}%` : `${p.marginPct}% margen`}
										</Badge>
									</div>
									<p class="text-xs text-muted-foreground">Vendió {money0(p.revenue)} · dejó {money0(p.profit)}</p>
								</div>
								<Button href="/catalogo/productos/{p.productId}" variant="outline" size="sm" class="shrink-0">Revisar precio</Button>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-xs text-muted-foreground">Ningún producto con costo cargado vendió por debajo del 10% de margen.</p>
				{/if}
			</div>
		</div>
	</Card.Root>

	<!-- 3. CATEGORÍAS QUE DEJAN PLATA + 4. SALUD DE CAJA -->
	<div class="grid gap-4 lg:grid-cols-2">
		<Card.Root class="flex flex-col justify-between gap-4 px-4 py-5">
			<div class="space-y-4">
				<div>
					<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Ganancia real por rubro · últimos 30 días</p>
					<h3 class="mt-0.5 text-base font-bold">{categoryHeadline}</h3>
				</div>

				{#if categories.length}
					<ul class="space-y-3">
						{#each categories as cat (cat.category)}
							{@const tight = (cat.marginPct ?? 100) < 14}
							{@const widthPct = Math.max(6, Math.round((Math.max(0, cat.grossProfit) / maxCatProfit) * 100))}
							<li class="space-y-1">
								<div class="flex items-baseline justify-between gap-2 text-sm">
									<span class="font-medium">{cat.category}</span>
									<span class="font-bold">
										{compactMoney(cat.grossProfit)} ganados
										{#if cat.marginPct !== null}
											<span class="font-normal {tight ? 'text-chart-2' : 'text-muted-foreground'}">({Math.round(cat.marginPct)}%)</span>
										{/if}
									</span>
								</div>
								<div class="h-3 overflow-hidden rounded bg-muted" aria-hidden="true">
									<div class="h-full rounded {tight ? 'bg-chart-2' : 'bg-chart-1'}" style:width="{widthPct}%"></div>
								</div>
								<p class="text-xs text-muted-foreground">Facturó {compactMoney(cat.revenue)} en total</p>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-muted-foreground">Todavía no hay suficientes ventas con costo cargado para comparar rubros.</p>
				{/if}
			</div>
			<p class="border-t pt-3 text-xs text-muted-foreground">
				En naranja los rubros que dejan menos de 14% de margen sobre lo vendido con costo.
			</p>
		</Card.Root>

		<Card.Root class="flex flex-col justify-between gap-4 px-4 py-5">
			<div class="space-y-4">
				<div>
					<p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">Arqueos de efectivo · últimos 30 días</p>
					<h3 class="mt-0.5 text-base font-bold">{cashHeadline}</h3>
				</div>

				{#if cash.cajas.length}
					<ul class="divide-y">
						{#each cash.cajas as caja (caja.key)}
							<li class="flex items-center justify-between gap-3 py-3 text-sm">
								<div>
									<p class="font-bold">{caja.label} <span class="font-normal text-muted-foreground">· {caja.turns} cierres</span></p>
									<p class="text-xs text-muted-foreground">
										{caja.exactTurns} cuadradas · {caja.shortTurns} con faltante · {caja.overTurns} con sobrante
									</p>
								</div>
								<span class="shrink-0 text-base font-extrabold {Math.abs(caja.netDiff) < 1 ? 'text-emerald-700' : caja.netDiff < 0 ? 'text-rose-700' : 'text-chart-1'}">
									{caja.netDiff > 0 ? "+" : ""}{money0(caja.netDiff)}
								</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-muted-foreground">No hubo cierres de caja en los últimos 30 días.</p>
				{/if}
			</div>

			<div class="flex items-center justify-between gap-2 border-t pt-3 text-xs text-muted-foreground">
				<span>Diferencia acumulada entre el efectivo contado al cerrar y el teórico del sistema.</span>
				<Button href="/ventas/resumen" variant="outline" size="sm" class="shrink-0">Ver cierres</Button>
			</div>
		</Card.Root>
	</div>
</div>
