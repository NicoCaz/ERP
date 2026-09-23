<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Card from "$lib/components/ui/card/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import DownloadIcon from "@lucide/svelte/icons/download";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatMoney } from "$lib/format-price";
	import { PAYMENT_LABELS } from "$lib/labels";

	let { data } = $props();

	const translateMethod = (method: string) => PAYMENT_LABELS[method] || method;

	const kpis = $derived([
		{ label: 'Ingresos', value: formatMoney(data.report.totalRevenue) },
		{ label: 'Ganancia', value: formatMoney(data.report.totalProfit) },
		{ label: 'Margen %', value: `${data.report.marginPercent.toFixed(1)}%` },
		{ label: 'Ticket Promedio', value: formatMoney(data.report.averageTicket) },
		{ label: 'Cantidad de Ventas', value: data.report.totalSales }
	]);

	function translateSegment(segment: string): string {
		const map: Record<string, string> = {
			GOBIERNO: 'Facturado (Gobierno)',
			MAYORISTA: 'Mayorista',
			EFECTIVO: 'Efectivo',
			POSNET: 'Posnet (QR/Tarjeta)'
		};
		return map[segment] || segment;
	}

	function exportCSV() {
		const rows: string[] = [];
		rows.push('Reporte de Ventas');
		rows.push(`Periodo: ${data.from} a ${data.to}`);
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

<PageHeader title="Reportes" description="Resumen de ventas y métricas del negocio." class="mb-4">
	<Button onclick={exportCSV} variant="outline">
		<DownloadIcon class="mr-2 h-4 w-4" />
		Exportar Excel
	</Button>
</PageHeader>

<form method="GET" class="flex items-end gap-4 mb-6">
	<div class="space-y-1">
		<label for="from-date" class="text-sm font-medium">Desde</label>
		<Input id="from-date" name="from" type="date" value={data.from} />
	</div>
	<div class="space-y-1">
		<label for="to-date" class="text-sm font-medium">Hasta</label>
		<Input id="to-date" name="to" type="date" value={data.to} />
	</div>
	<Button type="submit">Aplicar</Button>
</form>

<div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
	{#each kpis as kpi (kpi.label)}
		<Card.Root>
			<Card.Header class="pb-2">
				<Card.Description>{kpi.label}</Card.Description>
			</Card.Header>
			<Card.Content>
				<p class="text-2xl font-bold">{kpi.value}</p>
			</Card.Content>
		</Card.Root>
	{/each}
</div>

<div class="mb-6">
	<div class="flex items-end justify-between mb-3">
		<h3 class="text-lg font-semibold">Resumen del Día por Tipo de Venta</h3>
		<!-- Conserva el rango: solo cambia el día -->
		<form method="GET" class="flex items-end gap-4">
			<input type="hidden" name="from" value={data.from} />
			<input type="hidden" name="to" value={data.to} />
			<div class="space-y-1">
				<label for="day-date" class="text-sm font-medium">Día</label>
				<Input id="day-date" name="day" type="date" value={data.dailyBreakdown.date} />
			</div>
			<Button type="submit" size="sm">Ver día</Button>
		</form>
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
