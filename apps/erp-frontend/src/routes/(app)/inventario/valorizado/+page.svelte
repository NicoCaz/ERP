<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import SortHeader from "$lib/components/sort-header.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import Pagination from "$lib/components/pagination.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import { formatMoney } from "$lib/format-price";
	import EstimatedBadge from "$lib/components/estimated-badge.svelte";

	let { data } = $props();
</script>

<PageHeader
	title="Inventario Valorizado"
	description="Valor total del inventario a costo y a precio de venta."
	back="/inventario"
/>

<SearchForm placeholder="Buscar producto, SKU o código..." total={data.total} noun="producto" preserveParams={["limit"]} />

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head><SortHeader label="Producto" column="name" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Stock" column="stock" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Costo Promedio" column="avgCost" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Valor en Stock" defaultDesc /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Precio Venta" column="salePrice" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Valor Venta" column="saleValue" /></Table.Head>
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
					<Table.Cell class="text-right">{formatMoney(item.avgCost)}{#if item.costEstimated}<EstimatedBadge />{/if}</Table.Cell>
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
	{#if data.total > data.items.length}
		<p class="p-3 text-xs text-muted-foreground">Los totales incluyen todos los productos{data.q ? " encontrados" : ""}, no solo esta página.</p>
	{/if}
</div>

<Pagination total={data.total} limit={data.limit} />
