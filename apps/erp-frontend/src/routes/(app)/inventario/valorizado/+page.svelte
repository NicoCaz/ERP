<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatMoney } from "$lib/format-price";

	let { data } = $props();

	let truncated = $derived(data.items.length < data.total);
</script>

<PageHeader
	title="Inventario Valorizado"
	description="Valor total del inventario a costo y a precio de venta."
	back="/inventario"
/>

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
					<Table.Cell class="text-right">{formatMoney(data.totalCostValue)}</Table.Cell>
					<Table.Cell></Table.Cell>
					<Table.Cell class="text-right">
						{formatMoney(data.totalSaleValue)}
					</Table.Cell>
				</Table.Row>
			{/if}
		</Table.Body>
	</Table.Root>
	{#if truncated}
		<p class="p-3 text-xs text-muted-foreground">
			Se muestran {data.items.length} de {data.total} productos. Los totales incluyen todos.
		</p>
	{/if}
</div>
