<script lang="ts">
	import EstimatedBadge from '$lib/components/estimated-badge.svelte';
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Card from "$lib/components/ui/card/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import DownloadIcon from "@lucide/svelte/icons/download";
	import StoreIcon from "@lucide/svelte/icons/store";
	import BanknoteIcon from "@lucide/svelte/icons/banknote";
	import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
	import ChevronUpIcon from "@lucide/svelte/icons/chevron-up";
	import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
	import CircleCheckBigIcon from "@lucide/svelte/icons/circle-check-big";
	import CalendarIcon from "@lucide/svelte/icons/calendar";
	import { page } from "$app/state";
	import PageHeader from "$lib/components/page-header.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import SortHeader from "$lib/components/sort-header.svelte";
	import { listParams } from "$lib/list-params";
	import { matchesQuery, sortRows } from "$lib/table-sort";
	import { formatMoney } from "$lib/format-price";
	import { PAYMENT_LABELS } from "$lib/labels";

	let { data } = $props();

	const translateMethod = (method: string) => PAYMENT_LABELS[method] || method;

	let expandedProducts = $state<Record<string, boolean>>({});

	function toggleProducts(cajaKey: string) {
		expandedProducts[cajaKey] = !expandedProducts[cajaKey];
	}

	// One search filters every table; sort keys are prefixed per table so only one sorts at a time.
	type CajaProduct = (typeof data.dailyBreakdown.cajas)[number]['products'][number];
	type PaymentRow = (typeof data.report.byPaymentMethod)[number];
	type TopProduct = (typeof data.report.topProducts)[number];
	const CAJA_SORTS: Record<string, (p: CajaProduct) => unknown> = {
		caja_name: (p) => p.name,
		caja_units: (p) => p.unitsSold,
		caja_revenue: (p) => p.revenue,
		caja_cost: (p) => p.cost,
		caja_margin: (p) => p.marginPercent
	};
	const PM_SORTS: Record<string, (pm: PaymentRow) => unknown> = {
		pm_method: (pm) => translateMethod(pm.method),
		pm_total: (pm) => pm.total,
		pm_count: (pm) => pm.count
	};
	const TOP_SORTS: Record<string, (p: TopProduct) => unknown> = {
		top_name: (p) => p.name,
		top_units: (p) => p.units,
		top_revenue: (p) => p.revenue,
		top_margin: (p) => p.margin
	};
	const lp = $derived(listParams(page.url));
	const cajaProducts = $derived(
		Object.fromEntries<CajaProduct[]>(
			data.dailyBreakdown.cajas.map((c) => [c.key, sortRows(c.products.filter((p: CajaProduct) => matchesQuery(lp.q, p.name, p.sku)), CAJA_SORTS[lp.order], lp.sort)])
		)
	);
	const paymentMethods = $derived(sortRows(data.report.byPaymentMethod.filter((pm) => matchesQuery(lp.q, translateMethod(pm.method))), PM_SORTS[lp.order], lp.sort));
	const topProducts = $derived(sortRows(data.report.topProducts.filter((p) => matchesQuery(lp.q, p.name)), TOP_SORTS[lp.order], lp.sort));
	const resultCount = $derived(Object.values(cajaProducts).reduce((n, ps) => n + ps.length, 0) + paymentMethods.length + topProducts.length);

	const dayKpis = $derived([
		{ label: 'Facturación del Día', value: formatMoney(data.dailyBreakdown.totalRevenue), sub: `${data.dailyBreakdown.salesCount} operaciones` },
		{ label: 'Margen Bruto Est.', value: `${data.dailyBreakdown.marginPercent.toFixed(1)}%`, sub: formatMoney(data.dailyBreakdown.grossProfit) },
		{ label: 'Ticket Promedio', value: formatMoney(data.dailyBreakdown.averageTicket), sub: 'promedio por ticket' },
		{ label: 'Cobranza Inmediata', value: formatMoney(data.dailyBreakdown.totalCashIn), sub: 'Efectivo, QR, Tarjeta, Transf.' },
		{ label: 'Cuenta Corriente', value: formatMoney(data.dailyBreakdown.totalCredit), sub: 'Ventas a cobrar (fiado)' }
	]);

	const periodKpis = $derived([
		{ label: 'Ingresos Período', value: formatMoney(data.report.totalRevenue) },
		{ label: 'Ganancia Período', value: formatMoney(data.report.totalProfit) },
		{ label: 'Margen %', value: `${data.report.marginPercent.toFixed(1)}%` },
		{ label: 'Ticket Promedio', value: formatMoney(data.report.averageTicket) },
		{ label: 'Cantidad de Ventas', value: data.report.totalSales }
	]);

	function exportCSV() {
		const rows: string[] = [];
		rows.push('Reporte de Ventas y Análisis');
		rows.push(`Día analizado: ${data.dailyBreakdown.date}`);
		rows.push(`Período acumulado: ${data.from} a ${data.to}`);
		rows.push('');

		rows.push('--- RESUMEN DEL DÍA POR CAJA ---');
		rows.push('Caja,Total Facturado,Operaciones,Ticket Promedio,Margen %,Margen $,Minorista $,Mayorista $,Efectivo $,Tarjeta $,QR $,Transferencia $,Cta Cte $,Cobros de deuda en efectivo del turno $,Cobros de deuda con QR del turno $,Diferencia Arqueo $,Ajuste Conciliacion $,Nota Conciliacion');
		for (const c of data.dailyBreakdown.cajas) {
			const diff = c.session?.difference != null ? c.session.difference : '';
			const recAmount = c.session?.reconciliations?.length ? c.session.reconciliationAmount : '';
			const recNotes = (c.session?.reconciliations ?? []).map((r) => r.note).filter(Boolean).join(' | ');
			const safeRecNotes = /^[=+\-@\t\r]/.test(recNotes) ? `'${recNotes}` : recNotes;
			rows.push([
				`"${c.label}"`,
				c.totalRevenue,
				c.salesCount,
				c.averageTicket,
				c.marginPercent,
				c.grossProfit,
				c.minorista.total,
				c.mayorista.total,
				c.byMethod.CASH?.total ?? 0,
				c.byMethod.CARD?.total ?? 0,
				c.byMethod.QR?.total ?? 0,
				c.byMethod.TRANSFER?.total ?? 0,
				c.byMethod.ACCOUNT?.total ?? 0,
				c.session?.totalDebtCollected ?? 0,
				c.session?.totalDebtQr ?? 0,
				diff,
				recAmount,
				`"${safeRecNotes.replace(/"/g, '""')}"`
			].join(','));
		}
		rows.push('');

		rows.push('--- PRODUCTOS FACTURADOS POR CAJA (DÍA) ---');
		rows.push('Caja,Producto,SKU,Unidades,Facturado,Costo Est.,Margen %,Margen $,Costo estimado');
		for (const c of data.dailyBreakdown.cajas) {
			for (const p of c.products) {
				rows.push([
					`"${c.label}"`,
					`"${p.name.replace(/"/g, '""')}"`,
					`"${p.sku ?? ''}"`,
					p.unitsSold,
					p.revenue,
					p.cost,
					p.marginPercent,
					p.grossProfit,
					p.costEstimated ? 'Sí' : 'No'
				].join(','));
			}
		}
		rows.push('');

		rows.push('--- RESUMEN HISTÓRICO DEL PERÍODO ---');
		rows.push(`Ingresos,${data.report.totalRevenue}`);
		rows.push(`Ganancia,${data.report.totalProfit}`);
		rows.push(`Margen %,${data.report.marginPercent}`);
		rows.push(`Costo estimado a partir del precio,${data.report.estimatedCost}`);
		rows.push(`Ventas sin costo conocido,${data.report.uncostedRevenue}`);
		rows.push(`Ticket Promedio,${data.report.averageTicket}`);
		rows.push(`Cantidad de Ventas,${data.report.totalSales}`);
		rows.push('');

		rows.push('Método de Pago (Período),Total,Cantidad');
		for (const pm of data.report.byPaymentMethod) {
			rows.push(`${translateMethod(pm.method)},${pm.total},${pm.count}`);
		}
		rows.push('');

		rows.push('Top Productos (Período),Unidades,Ingresos,Costo,Margen,Costo estimado');
		for (const p of data.report.topProducts) {
			rows.push(`"${p.name.replace(/"/g, '""')}",${p.units},${p.revenue},${p.cost},${p.margin},${p.costEstimated ? 'Sí' : 'No'}`);
		}

		const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `analisis-ventas-${data.dailyBreakdown.date}.csv`;
		a.click();
		URL.revokeObjectURL(url);
	}
</script>

{#snippet costNote(r: { estimatedCost: number; uncostedRevenue: number })}
	{#if r.estimatedCost > 0 || r.uncostedRevenue > 0}
		<p class="text-xs text-muted-foreground">
			{#if r.estimatedCost > 0}{formatMoney(r.estimatedCost)} del costo es estimado a partir del precio de venta.{/if}
			{#if r.uncostedRevenue > 0}Hay {formatMoney(r.uncostedRevenue)} vendidos sin costo conocido: la ganancia real es menor.{/if}
		</p>
	{/if}
{/snippet}

<PageHeader title="Análisis y Reportes" description="Desglose por caja, tipo de venta, medios de cobro y arqueo diario." class="mb-4">
	<Button onclick={exportCSV} variant="outline">
		<DownloadIcon class="mr-2 h-4 w-4" />
		Exportar Excel (CSV)
	</Button>
</PageHeader>

<!-- SECCIÓN 1: CONTROL DIARIO CAJA POR CAJA -->
<div class="space-y-6 mb-10 tabular-nums">
	<!-- Selector de fecha para el día analizado -->
	<div class="flex flex-wrap flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border bg-card shadow-xs">
		<div class="flex items-center gap-2.5">
			<CalendarIcon class="size-5 text-primary" />
			<div>
				<h2 class="text-base font-bold">Análisis Diario por Caja</h2>
				<p class="text-xs text-muted-foreground">Auditoría detallada por puesto de cobro, lista de precios y productos.</p>
			</div>
		</div>

		<form method="GET" class="flex flex-wrap items-center gap-2">
			<input type="hidden" name="from" value={data.from} />
			<input type="hidden" name="to" value={data.to} />
			<div class="flex items-center gap-2">
				<label for="day-date" class="text-xs font-semibold uppercase text-muted-foreground">Fecha:</label>
				<Input id="day-date" name="day" type="date" value={data.dailyBreakdown.date} class="h-9 w-auto text-sm" />
			</div>
			<Button type="submit" class="h-9">Ver Día</Button>
		</form>
	</div>

	<!-- KPIs globales del día seleccionado -->
	<div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
		{#each dayKpis as kpi (kpi.label)}
			<Card.Root class="p-4 flex flex-col justify-between">
				<span class="text-xs font-medium text-muted-foreground">{kpi.label}</span>
				<div class="my-1">
					<p class="text-2xl font-extrabold tracking-tight">{kpi.value}</p>
				</div>
				<span class="text-[11px] text-muted-foreground">{kpi.sub}</span>
			</Card.Root>
		{/each}
	</div>

	{@render costNote(data.dailyBreakdown)}

	<SearchForm placeholder="Buscar producto o medio de pago..." total={resultCount} noun="resultado" preserveParams={["day", "from", "to"]} />

	<!-- Desglose por Caja -->
	<div class="space-y-6">
		{#each data.dailyBreakdown.cajas as caja (caja.key)}
			{@const isExpanded = expandedProducts[caja.key] ?? false}
			{@const products = cajaProducts[caja.key] ?? []}
			{@const displayedProducts = isExpanded ? products : products.slice(0, 5)}
			<div class="rounded-xl border bg-card text-card-foreground shadow-xs overflow-hidden">
				<!-- Header de la caja -->
				<div class="border-b bg-muted/30 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
					<div class="flex items-center gap-3">
						<div class="p-2.5 rounded-lg bg-primary/10 text-primary">
							<StoreIcon class="size-5" />
						</div>
						<div>
							<div class="flex items-center gap-2">
								<h3 class="text-lg font-bold">{caja.label}</h3>
								{#if caja.session}
									<span class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium {caja.session.status === 'OPEN' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300'}">
										{caja.session.status === 'OPEN' ? 'Sesión Abierta' : 'Sesión Cerrada'}
									</span>
								{:else}
									<span class="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400">
										Sin sesión abierta en el día
									</span>
								{/if}
							</div>
							<p class="text-xs text-muted-foreground mt-0.5">
								{#if caja.session?.cajeroName}
									Cajero: <span class="font-medium text-foreground">{caja.session.cajeroName}</span> • 
								{/if}
								{#if caja.salesCount > 0}
									{caja.salesCount} {caja.salesCount === 1 ? 'operación' : 'operaciones'} •
									<a href="/ventas/resumen?caja={caja.key}&from={data.dailyBreakdown.date}&to={data.dailyBreakdown.date}" class="underline">Imprimir resumen</a>
								{:else}
									Sin operaciones registradas
								{/if}
							</p>
						</div>
					</div>

					<!-- Métricas clave de la caja -->
					<div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left md:text-right">
						<div class="bg-background/80 rounded-lg p-2 md:p-0 md:bg-transparent border md:border-0">
							<span class="text-[11px] uppercase tracking-wider text-muted-foreground block">Total Facturado</span>
							<span class="text-lg font-extrabold text-primary block">{formatMoney(caja.totalRevenue)}</span>
						</div>
						<div class="bg-background/80 rounded-lg p-2 md:p-0 md:bg-transparent border md:border-0">
							<span class="text-[11px] uppercase tracking-wider text-muted-foreground block">Ticket Promedio</span>
							<span class="text-base font-semibold block">{formatMoney(caja.averageTicket)}</span>
						</div>
						<div class="bg-background/80 rounded-lg p-2 md:p-0 md:bg-transparent border md:border-0">
							<span class="text-[11px] uppercase tracking-wider text-muted-foreground block">Margen Bruto</span>
							<span class="text-base font-semibold {caja.marginPercent > 0 ? 'text-emerald-600' : 'text-foreground'} block">
								{caja.marginPercent.toFixed(1)}% <span class="text-xs font-normal">({formatMoney(caja.grossProfit)})</span>
							</span>
						</div>
						<div class="bg-background/80 rounded-lg p-2 md:p-0 md:bg-transparent border md:border-0">
							<span class="text-[11px] uppercase tracking-wider text-muted-foreground block">Cobrado en Mano</span>
							<span class="text-base font-semibold block">{formatMoney(caja.cashInTotal)}</span>
						</div>
					</div>
				</div>

				<!-- Cuerpo de la caja: Desglose por tipo, cobros y arqueo -->
				<div class="p-4 sm:p-5 space-y-5">
					<!-- Fila 1: Minorista vs Mayorista y Medios de Pago -->
					<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
						<!-- Segmentos Minorista / Mayorista -->
						<div class="rounded-lg border bg-muted/15 p-3.5 space-y-2">
							<h4 class="text-xs font-bold uppercase tracking-wider text-muted-foreground">Desglose por Tipo de Venta</h4>
							<div class="grid grid-cols-2 gap-2 text-sm">
								<div class="p-2.5 rounded-md bg-background border flex flex-col justify-between">
									<span class="text-xs text-muted-foreground">Minorista</span>
									<span class="text-base font-bold mt-1">{formatMoney(caja.minorista.total)}</span>
									<span class="text-[11px] text-muted-foreground">{caja.minorista.count} ventas • {caja.minorista.percent}%</span>
								</div>
								<div class="p-2.5 rounded-md bg-background border flex flex-col justify-between">
									<span class="text-xs text-muted-foreground">Mayorista</span>
									<span class="text-base font-bold mt-1">{formatMoney(caja.mayorista.total)}</span>
									<span class="text-[11px] text-muted-foreground">{caja.mayorista.count} ventas • {caja.mayorista.percent}%</span>
								</div>
							</div>
						</div>

						<!-- Medios de Pago -->
						<div class="rounded-lg border bg-muted/15 p-3.5 space-y-2">
							<h4 class="text-xs font-bold uppercase tracking-wider text-muted-foreground">Cobranza por Medio de Pago</h4>
							<div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-xs">
								{#each Object.entries(caja.byMethod) as [method, mdata] (method)}
									{@const m = mdata as { total: number; count: number }}
									<div class="p-2 rounded bg-background border flex flex-col justify-between {method === 'ACCOUNT' && m.total > 0 ? 'border-amber-400 bg-amber-50/30' : ''}">
										<span class="text-[11px] text-muted-foreground truncate">{translateMethod(method)}</span>
										<span class="font-bold text-sm mt-0.5">{formatMoney(m.total)}</span>
										<span class="text-[10px] text-muted-foreground">{m.count} pagos</span>
									</div>
								{/each}
							</div>
						</div>
					</div>

					<!-- Control de Arqueo (si hubo sesión de caja) -->
					{#if caja.session}
						<div class="rounded-lg border p-3.5 bg-amber-500/5 border-amber-500/20 text-xs">
							<div class="flex flex-wrap flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
								<div class="flex items-center gap-1.5 font-bold text-foreground">
									<BanknoteIcon class="size-4 text-amber-600" />
									<span>Control de Arqueo de Efectivo</span>
									<a href="/ventas/resumen?caja={caja.key}&from={data.dailyBreakdown.date.slice(0, 8)}01&to={data.dailyBreakdown.date}" class="font-normal underline">Ver historial de cierres</a>
									{#if caja.session.status === 'CLOSED'}
										{@const recFrom = caja.session.openedDateFrom ?? data.dailyBreakdown.date}
										{@const recTo = caja.session.openedDateTo ?? recFrom}
										<a href="/ventas/resumen?caja={caja.key}&from={recFrom}&to={recTo}" class="font-normal text-blue-700 underline">
											{caja.session.reconciliations.length ? 'Editar conciliación' : 'Conciliar cierre'}
										</a>
									{/if}
								</div>
								{#if caja.session.difference !== null}
									{#if Math.abs(caja.session.difference) < 0.01}
										<span class="inline-flex items-center gap-1 text-emerald-700 bg-emerald-100 font-bold px-2.5 py-0.5 rounded-full">
											<CircleCheckBigIcon class="size-3.5" /> {caja.session.reconciliations.length ? 'Caja Cuadrada (conciliada)' : 'Caja Cuadrada'}
										</span>
									{:else if caja.session.difference < 0}
										<span class="inline-flex items-center gap-1 text-rose-700 bg-rose-100 font-bold px-2.5 py-0.5 rounded-full">
											<TriangleAlertIcon class="size-3.5" /> Faltante de Efectivo: {formatMoney(Math.abs(caja.session.difference))}
										</span>
									{:else}
										<span class="inline-flex items-center gap-1 text-blue-700 bg-blue-100 font-bold px-2.5 py-0.5 rounded-full">
											<CircleCheckBigIcon class="size-3.5" /> Sobrante de Efectivo: {formatMoney(caja.session.difference)}
										</span>
									{/if}
								{:else}
									<span class="text-muted-foreground italic">Sesión abierta (arqueo al cierre)</span>
								{/if}
							</div>

							<div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-muted-foreground pt-1 border-t border-border/40">
								<div>Apertura: <span class="font-semibold text-foreground">{formatMoney(caja.session.openingCash)}</span></div>
								<div>Ventas en efectivo del turno: <span class="font-semibold text-foreground">+{formatMoney(caja.session.cashRevenue)}</span></div>
								<div>Cobros de deuda en efectivo del turno: <span class="font-semibold text-foreground">+{formatMoney(caja.session.totalDebtCollected)}</span></div>
								{#if caja.session.totalDebtQr > 0}
									<div>Cobros de deuda con QR (fuera del efectivo): <span class="font-semibold text-foreground">{formatMoney(caja.session.totalDebtQr)}</span></div>
								{/if}
								<div>Retiros/Gastos: <span class="font-semibold text-foreground">-{formatMoney(caja.session.totalWithdrawn)}</span></div>
								<div>Teórico Esperado: <span class="font-semibold text-foreground">{formatMoney(caja.session.expectedCash)}</span></div>
								{#if caja.session.closingCash !== null}
									<div>Declarado al Cierre: <span class="font-bold text-foreground">{formatMoney(caja.session.closingCash)}</span></div>
								{/if}
							</div>
							{#if caja.session.reconciliations.length > 0}
								<div class="mt-2 pt-2 border-t border-border/40 space-y-1 text-xs">
									<div class="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
										{#if caja.session.rawDifference !== null}
											<div>
												Diferencia al cierre (cajero):
												<span class="font-semibold text-foreground">
													{caja.session.rawDifference < 0
														? `-${formatMoney(-caja.session.rawDifference)}`
														: caja.session.rawDifference > 0
															? `+${formatMoney(caja.session.rawDifference)}`
															: formatMoney(0)}
												</span>
											</div>
										{/if}
										<div>
											Ajuste conciliado:
											<span class="font-semibold text-emerald-700">
												{caja.session.reconciliationAmount > 0
													? `+${formatMoney(caja.session.reconciliationAmount)}`
													: caja.session.reconciliationAmount < 0
														? `-${formatMoney(-caja.session.reconciliationAmount)}`
														: formatMoney(0)}
											</span>
										</div>
									</div>
									{#each caja.session.reconciliations as rec (rec.sessionId)}
										<p class="text-muted-foreground">
											<span class="font-medium text-foreground">Conciliación:</span>
											{rec.note}{#if rec.reconciledBy} · <span class="italic">{rec.reconciledBy}</span>{/if}
										</p>
									{/each}
								</div>
							{/if}
						</div>
					{/if}

					<!-- Productos vendidos en esta caja -->
					<div>
						<div class="flex items-center justify-between mb-2">
							<h4 class="text-xs font-bold uppercase tracking-wider text-muted-foreground">
								Productos Facturados en esta Caja ({products.length})
							</h4>
							{#if products.length > 5}
								<Button variant="ghost" size="sm" class="h-7 text-xs font-medium cursor-pointer" onclick={() => toggleProducts(caja.key)}>
									{#if isExpanded}
										<ChevronUpIcon class="mr-1 size-3.5" /> Ver menos (Top 5)
									{:else}
										<ChevronDownIcon class="mr-1 size-3.5" /> Ver todos ({products.length})
									{/if}
								</Button>
							{/if}
						</div>

						<div class="rounded-lg border bg-card overflow-hidden">
							<Table.Root>
								<Table.Header>
									<Table.Row class="text-xs bg-muted/40">
										<Table.Head><SortHeader label="Producto" column="caja_name" /></Table.Head>
										<Table.Head class="text-right"><SortHeader label="Unidades" column="caja_units" /></Table.Head>
										<Table.Head class="text-right"><SortHeader label="Total Facturado" column="caja_revenue" /></Table.Head>
										<Table.Head class="text-right"><SortHeader label="Costo Est." column="caja_cost" /></Table.Head>
										<Table.Head class="text-right"><SortHeader label="Margen" column="caja_margin" /></Table.Head>
									</Table.Row>
								</Table.Header>
								<Table.Body>
									{#each displayedProducts as p (p.productId)}
										<Table.Row class="text-xs">
											<Table.Cell class="font-medium">
												{p.name}
												{#if p.sku}
													<span class="text-[10px] text-muted-foreground ml-1 font-mono">({p.sku})</span>
												{/if}
											</Table.Cell>
											<Table.Cell class="text-right font-medium">{p.unitsSold}</Table.Cell>
											<Table.Cell class="text-right font-bold">{formatMoney(p.revenue)}</Table.Cell>
											<Table.Cell class="text-right text-muted-foreground">{formatMoney(p.cost)}{#if p.costEstimated}<EstimatedBadge />{/if}</Table.Cell>
											<Table.Cell class="text-right font-semibold {p.marginPercent > 0 ? 'text-emerald-600' : 'text-foreground'}">
												{p.marginPercent.toFixed(1)}%
											</Table.Cell>
										</Table.Row>
									{:else}
										<Table.Row>
											<Table.Cell colspan={5} class="h-12 text-center text-muted-foreground text-xs">
												No se registraron ventas de productos en esta caja para este día.
											</Table.Cell>
										</Table.Row>
									{/each}
								</Table.Body>
							</Table.Root>
						</div>
					</div>
				</div>
			</div>
		{:else}
			<div class="rounded-xl border border-dashed p-8 text-center bg-card text-muted-foreground">
				No se registraron ventas ni sesiones en ninguna caja para la fecha seleccionada ({data.dailyBreakdown.date}).
			</div>
		{/each}
	</div>
</div>

<!-- SECCIÓN 2: RESUMEN HISTÓRICO Y ACUMULADO DEL PERÍODO -->
<div class="pt-6 border-t space-y-6 tabular-nums">
	<div class="flex flex-wrap flex-col sm:flex-row sm:items-center justify-between gap-4">
		<div>
			<h2 class="text-lg font-bold">Todas las cajas juntas</h2>
			<p class="text-xs text-muted-foreground">Para ver una sola caja: <a href="/ventas/resumen" class="underline">Cierre diario</a>.</p>
		</div>

		<form method="GET" class="flex flex-wrap items-end gap-3">
			<input type="hidden" name="day" value={data.dailyBreakdown.date} />
			<div class="space-y-1">
				<label for="from-date" class="text-xs font-medium">Desde</label>
				<Input id="from-date" name="from" type="date" value={data.from} class="h-9 w-auto text-sm" />
			</div>
			<div class="space-y-1">
				<label for="to-date" class="text-xs font-medium">Hasta</label>
				<Input id="to-date" name="to" type="date" value={data.to} class="h-9 w-auto text-sm" />
			</div>
			<Button type="submit" class="h-9">Filtrar Período</Button>
		</form>
	</div>

	<div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
		{#each periodKpis as kpi (kpi.label)}
			<Card.Root class="p-4 flex flex-col justify-between">
				<Card.Description class="text-xs">{kpi.label}</Card.Description>
				<p class="text-xl font-bold mt-1">{kpi.value}</p>
			</Card.Root>
		{/each}
	</div>

	{@render costNote(data.report)}

	<div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
		<div>
			<h3 class="text-sm font-semibold mb-3">Cobranzas por Método de Pago (Período)</h3>
			<div class="rounded-lg border bg-card overflow-hidden">
				<Table.Root>
					<Table.Header>
						<Table.Row class="text-xs bg-muted/30">
							<Table.Head><SortHeader label="Método" column="pm_method" /></Table.Head>
							<Table.Head class="text-right"><SortHeader label="Total" column="pm_total" /></Table.Head>
							<Table.Head class="text-right"><SortHeader label="Operaciones" column="pm_count" /></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each paymentMethods as pm}
							<Table.Row class="text-xs">
								<Table.Cell class="font-medium">{translateMethod(pm.method)}</Table.Cell>
								<Table.Cell class="text-right font-bold">{formatMoney(pm.total)}</Table.Cell>
								<Table.Cell class="text-right text-muted-foreground">{pm.count}</Table.Cell>
							</Table.Row>
						{:else}
							<Table.Row>
								<Table.Cell colspan={3} class="h-12 text-center text-muted-foreground">Sin datos</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</div>

		<div>
			<h3 class="text-sm font-semibold mb-3">Top Productos Más Vendidos (Período)</h3>
			<div class="rounded-lg border bg-card overflow-hidden">
				<Table.Root>
					<Table.Header>
						<Table.Row class="text-xs bg-muted/30">
							<Table.Head><SortHeader label="Producto" column="top_name" /></Table.Head>
							<Table.Head class="text-right"><SortHeader label="Unidades" column="top_units" /></Table.Head>
							<Table.Head class="text-right"><SortHeader label="Ingresos" column="top_revenue" /></Table.Head>
							<Table.Head class="text-right"><SortHeader label="Margen" column="top_margin" /></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each topProducts as product}
							<Table.Row class="text-xs">
								<Table.Cell class="font-medium">{product.name}</Table.Cell>
								<Table.Cell class="text-right">{product.units}</Table.Cell>
								<Table.Cell class="text-right font-bold">{formatMoney(product.revenue)}</Table.Cell>
								<Table.Cell class="text-right font-medium {product.margin > 0 ? 'text-emerald-600' : 'text-foreground'}">{product.margin.toFixed(1)}%{#if product.costEstimated}<EstimatedBadge />{/if}</Table.Cell>
							</Table.Row>
						{:else}
							<Table.Row>
								<Table.Cell colspan={4} class="h-12 text-center text-muted-foreground">Sin datos</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		</div>
	</div>
</div>
