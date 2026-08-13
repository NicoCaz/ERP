<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";

	interface ValuedInventoryItem {
		productName: string;
		productSku: string;
		stock: number;
		avgCost: number;
		stockValue: number;
		salePrice: number;
		saleValue: number;
	}

	interface PageData {
		items: ValuedInventoryItem[];
	}

	let { data }: { data: PageData } = $props();

	let totalStockValue = $derived(
		data.items.reduce((sum, item) => sum + item.stockValue, 0)
	);

	let totalSaleValue = $derived(
		data.items.reduce((sum, item) => sum + item.saleValue, 0)
	);

	function formatMoney(value: number): string {
		return '$' + value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/inventario">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Inventario Valorizado</h2>
		<p class="text-muted-foreground">Valor total del inventario a costo y a precio de venta.</p>
	</div>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Producto</Table.Head>
				<Table.Head class="text-right">Stock</Table.Head>
				<Table.Head class="text-right">Costo Promedio</Table.Head>
				<Table.Head class="text-right">Valor en Stock</Table.Head>
				<Table.Head class="text-right">Precio Venta</Table.Head>
				<Table.Head class="text-right">Valor Venta</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.items as item}
				<Table.Row>
					<Table.Cell>
						<div class="font-medium">{item.productName}</div>
						<div class="text-xs text-muted-foreground font-mono">{item.productSku}</div>
					</Table.Cell>
					<Table.Cell class="text-right font-bold">{item.stock}</Table.Cell>
					<Table.Cell class="text-right">{formatMoney(item.avgCost)}</Table.Cell>
					<Table.Cell class="text-right font-medium">{formatMoney(item.stockValue)}</Table.Cell>
					<Table.Cell class="text-right">{formatMoney(item.salePrice)}</Table.Cell>
					<Table.Cell class="text-right font-medium">{formatMoney(item.saleValue)}</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={6} class="h-24 text-center">
						No hay datos de inventario valorizado.
					</Table.Cell>
				</Table.Row>
			{/each}
			{#if data.items.length > 0}
				<Table.Row class="font-bold bg-muted/50">
					<Table.Cell colspan={3} class="text-right">Totales:</Table.Cell>
					<Table.Cell class="text-right">{formatMoney(totalStockValue)}</Table.Cell>
					<Table.Cell></Table.Cell>
					<Table.Cell class="text-right">{formatMoney(totalSaleValue)}</Table.Cell>
				</Table.Row>
			{/if}
		</Table.Body>
	</Table.Root>
</div>
