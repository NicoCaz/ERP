<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Card from "$lib/components/ui/card/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import DownloadIcon from "@lucide/svelte/icons/download";

	interface PaymentMethodSummary {
		method: string;
		total: number;
		count: number;
	}

	interface TopProduct {
		name: string;
		units: number;
		revenue: number;
		cost: number;
		margin: number;
	}

	interface SalesSummary {
		totalRevenue: number;
		totalProfit: number;
		marginPercent: number;
		averageTicket: number;
		totalSales: number;
		byPaymentMethod: PaymentMethodSummary[];
		topProducts: TopProduct[];
	}

	interface DailySegmentSummary {
		segment: string;
		total: number;
		count: number;
	}

	interface DailyBreakdown {
		date: string;
		totalRevenue: number;
		salesCount: number;
		segments: DailySegmentSummary[];
	}

	interface PageData {
		report: SalesSummary;
		from: string;
		to: string;
		dailyBreakdown: DailyBreakdown;
	}

	let { data }: { data: PageData } = $props();

	let fromDate = $state(data.from);
	let toDate = $state(data.to);
	let dayDate = $state(data.dailyBreakdown.date);

	function translateSegment(segment: string): string {
		const map: Record<string, string> = {
			GOBIERNO: 'Facturado (Gobierno)',
			MAYORISTA: 'Mayorista',
			EFECTIVO: 'Efectivo',
			POSNET: 'Posnet (QR/Tarjeta)'
		};
		return map[segment] || segment;
	}

	function applyDayFilter() {
		const params = new URLSearchParams(window.location.search);
		params.set('day', dayDate);
		window.location.href = `/reportes?${params.toString()}`;
	}

	function formatMoney(value: number): string {
		return '$' + Number(value).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	function translateMethod(method: string): string {
		const map: Record<string, string> = {
			CASH: 'Efectivo',
			CARD: 'Tarjeta',
			TRANSFER: 'Transferencia',
			ACCOUNT: 'Cuenta Corriente'
		};
		return map[method] || method;
	}

	function applyFilter() {
		const params = new URLSearchParams({ from: fromDate, to: toDate });
		window.location.href = `/reportes?${params.toString()}`;
	}

	function exportCSV() {
		const rows: string[] = [];
		rows.push('Reporte de Ventas');
		rows.push(`Periodo: ${fromDate} a ${toDate}`);
		rows.push('');

		rows.push('Resumen');
		rows.push(`Ingresos,${data.report.totalRevenue}`);
		rows.push(`Ganancia,${data.report.totalProfit}`);
		rows.push(`Margen %,${data.report.marginPercent}`);
		rows.push(`Ticket Promedio,${data.report.averageTicket}`);
		rows.push(`Cantidad de Ventas,${data.report.totalSales}`);
		rows.push('');

		rows.push(`Resumen del Día,${data.dailyBreakdown.date}`);
		for (const s of data.dailyBreakdown.segments) {
			rows.push(`${translateSegment(s.segment)},${s.total},${s.count}`);
		}
		rows.push('');

		rows.push('Método de Pago,Total,Cantidad');
		for (const pm of data.report.byPaymentMethod) {
			rows.push(`${translateMethod(pm.method)},${pm.total},${pm.count}`);
		}
		rows.push('');

		rows.push('Producto,Unidades,Ingresos,Costo,Margen');
		for (const p of data.report.topProducts) {
			rows.push(`"${p.name}",${p.units},${p.revenue},${p.cost},${p.margin}`);
		}

		const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = `reporte-ventas-${new Date().toISOString().split('T')[0]}.csv`;
		a.click();
		URL.revokeObjectURL(url);
	}
</script>

<div class="flex items-center justify-between mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Reportes</h2>
		<p class="text-muted-foreground">Resumen de ventas y métricas del negocio.</p>
	</div>
	<Button onclick={exportCSV} variant="outline">
		<DownloadIcon class="mr-2 h-4 w-4" />
		Exportar Excel
	</Button>
</div>

<div class="flex items-end gap-4 mb-6">
	<div class="space-y-1">
		<label for="from-date" class="text-sm font-medium">Desde</label>
		<Input id="from-date" type="date" bind:value={fromDate} />
	</div>
	<div class="space-y-1">
		<label for="to-date" class="text-sm font-medium">Hasta</label>
		<Input id="to-date" type="date" bind:value={toDate} />
	</div>
	<Button onclick={applyFilter}>Aplicar</Button>
</div>

<div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Description>Ingresos</Card.Description>
		</Card.Header>
		<Card.Content>
			<p class="text-2xl font-bold">{formatMoney(data.report.totalRevenue)}</p>
		</Card.Content>
	</Card.Root>
	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Description>Ganancia</Card.Description>
		</Card.Header>
		<Card.Content>
			<p class="text-2xl font-bold">{formatMoney(data.report.totalProfit)}</p>
		</Card.Content>
	</Card.Root>
	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Description>Margen %</Card.Description>
		</Card.Header>
		<Card.Content>
			<p class="text-2xl font-bold">{data.report.marginPercent.toFixed(1)}%</p>
		</Card.Content>
	</Card.Root>
	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Description>Ticket Promedio</Card.Description>
		</Card.Header>
		<Card.Content>
			<p class="text-2xl font-bold">{formatMoney(data.report.averageTicket)}</p>
		</Card.Content>
	</Card.Root>
	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Description>Cantidad de Ventas</Card.Description>
		</Card.Header>
		<Card.Content>
			<p class="text-2xl font-bold">{data.report.totalSales}</p>
		</Card.Content>
	</Card.Root>
</div>

<div class="mb-6">
	<div class="flex items-end justify-between mb-3">
		<h3 class="text-lg font-semibold">Resumen del Día por Tipo de Venta</h3>
		<div class="flex items-end gap-4">
			<div class="space-y-1">
				<label for="day-date" class="text-sm font-medium">Día</label>
				<Input id="day-date" type="date" bind:value={dayDate} />
			</div>
			<Button onclick={applyDayFilter} size="sm">Ver día</Button>
		</div>
	</div>
	<div class="rounded-md border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Tipo de Venta</Table.Head>
					<Table.Head class="text-right">Total</Table.Head>
					<Table.Head class="text-right">Operaciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.dailyBreakdown.segments as s}
					<Table.Row>
						<Table.Cell class="font-medium">{translateSegment(s.segment)}</Table.Cell>
						<Table.Cell class="text-right">{formatMoney(s.total)}</Table.Cell>
						<Table.Cell class="text-right">{s.count}</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row>
						<Table.Cell colspan={3} class="h-16 text-center">Sin datos</Table.Cell>
					</Table.Row>
				{/each}
				<Table.Row class="font-semibold border-t-2">
					<Table.Cell>Total del día</Table.Cell>
					<Table.Cell class="text-right">{formatMoney(data.dailyBreakdown.totalRevenue)}</Table.Cell>
					<Table.Cell class="text-right">{data.dailyBreakdown.salesCount}</Table.Cell>
				</Table.Row>
			</Table.Body>
		</Table.Root>
	</div>
</div>

<div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
	<div>
		<h3 class="text-lg font-semibold mb-3">Métodos de Pago</h3>
		<div class="rounded-md border bg-card">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Método</Table.Head>
						<Table.Head class="text-right">Total</Table.Head>
						<Table.Head class="text-right">Operaciones</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each data.report.byPaymentMethod as pm}
						<Table.Row>
							<Table.Cell class="font-medium">{translateMethod(pm.method)}</Table.Cell>
							<Table.Cell class="text-right">{formatMoney(pm.total)}</Table.Cell>
							<Table.Cell class="text-right">{pm.count}</Table.Cell>
						</Table.Row>
					{:else}
						<Table.Row>
							<Table.Cell colspan={3} class="h-16 text-center">Sin datos</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	</div>
</div>

<div>
	<h3 class="text-lg font-semibold mb-3">Productos Más Vendidos</h3>
	<div class="rounded-md border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Producto</Table.Head>
					<Table.Head class="text-right">Unidades</Table.Head>
					<Table.Head class="text-right">Ingresos</Table.Head>
					<Table.Head class="text-right">Costo</Table.Head>
					<Table.Head class="text-right">Margen</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.report.topProducts as product}
					<Table.Row>
						<Table.Cell class="font-medium">{product.name}</Table.Cell>
						<Table.Cell class="text-right">{product.units}</Table.Cell>
						<Table.Cell class="text-right">{formatMoney(product.revenue)}</Table.Cell>
						<Table.Cell class="text-right">{formatMoney(product.cost)}</Table.Cell>
						<Table.Cell class="text-right">{product.margin.toFixed(1)}%</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row>
						<Table.Cell colspan={5} class="h-16 text-center">Sin datos</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
</div>
