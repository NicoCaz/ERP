<script lang="ts">
	import SortHeader from "$lib/components/sort-header.svelte";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import PackageIcon from "@lucide/svelte/icons/package";
	import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import { formatMoney } from "$lib/format-price";
	import EstimatedBadge from "$lib/components/estimated-badge.svelte";

	// La busqueda y el paginado son server-side: el inventario entero no entra en una pagina.
	let { data } = $props();

	// Subtotal de las filas visibles, no del inventario completo: el total real esta en /inventario/valorizado.
	let totalValorizado = $derived(
		data.inventory.reduce((sum, item) => sum + item.quantity * Number(item.avgCost), 0)
	);
</script>

<PageHeader title="Inventario" description="Consulta el stock disponible y el costo promedio de tu mercadería." class="mb-4">
	<div class="flex flex-wrap items-center gap-2">
		<Button href="/inventario/movimientos" variant="outline">
			<ArrowRightIcon class="mr-2 h-4 w-4" />
			Movimientos
		</Button>
		<Button href="/inventario/valorizado" variant="outline">
			Valorizado
		</Button>
		<Button href="/inventario/ajuste" variant="secondary">
			<PackageIcon class="mr-2 h-4 w-4" />
			Ajuste Manual
		</Button>
		<Button href="/inventario/compras/nuevo" variant="default">
			<PlusIcon class="mr-2 h-4 w-4" />
			Registrar Compra
		</Button>
	</div>
</PageHeader>

<SearchForm placeholder="Buscar por SKU o Nombre..." total={data.total} noun="producto" />

<div class="rounded-md border bg-card">
	<Table.Root class="tabular-nums">
		<Table.Header>
			<Table.Row>
				<Table.Head class="w-12"></Table.Head>
				<Table.Head><SortHeader label="SKU" column="sku" /></Table.Head>
				<Table.Head><SortHeader label="Producto" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Stock Actual" column="quantity" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Costo Promedio (WAC)" column="avgCost" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Valorizado" column="value" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Estado" column="status" /></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.inventory as item}
				<Table.Row>
					<Table.Cell>
						{#if item.product.imageUrl}
							<img
								src={item.product.imageUrl}
								alt={item.product.name}
								class="h-8 w-8 rounded object-cover"
							/>
						{:else}
							<div class="h-8 w-8 rounded bg-muted flex items-center justify-center">
								<PackageIcon class="h-4 w-4 text-muted-foreground" />
							</div>
						{/if}
					</Table.Cell>
					<Table.Cell class="font-medium font-mono text-sm">{item.product.sku || '—'}</Table.Cell>
					<Table.Cell>{item.product.name}</Table.Cell>
					<Table.Cell class="text-right font-bold">
						{item.quantity} 
						<span class="text-xs font-normal text-muted-foreground ml-1">{item.product.unitLabel}</span>
					</Table.Cell>
					<Table.Cell class="text-right">
						{formatMoney(item.avgCost)}{#if item.costEstimated}<EstimatedBadge />{/if}
					</Table.Cell>
					<Table.Cell class="text-right font-medium">
						{formatMoney(item.quantity * Number(item.avgCost))}
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if item.quantity <= 0}
							<Badge variant="destructive">Sin Stock</Badge>
						{:else if item.product.minStock > 0 && item.quantity < item.product.minStock}
							<Badge variant="destructive" class="bg-red-600 text-white">Bajo mínimo</Badge>
						{:else if item.quantity < 10}
							<Badge variant="secondary" class="bg-amber-100 text-amber-900 border-amber-300">Stock bajo</Badge>
						{:else}
							<Badge variant="default" class="bg-green-600 hover:bg-green-700">Óptimo</Badge>
						{/if}
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={7} class="h-24 text-center">
						No se encontraron productos en el inventario.
					</Table.Cell>
				</Table.Row>
			{/each}
			{#if data.inventory.length > 0}
				<Table.Row class="font-bold bg-muted/50">
					<Table.Cell colspan={5} class="text-right">Valorizado (esta página):</Table.Cell>
					<Table.Cell class="text-right">{formatMoney(totalValorizado)}</Table.Cell>
					<Table.Cell></Table.Cell>
				</Table.Row>
			{/if}
		</Table.Body>
	</Table.Root>
</div>

<Pagination total={data.total} limit={data.limit} />
