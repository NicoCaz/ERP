<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import PackageIcon from "@lucide/svelte/icons/package";
	import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";

	interface InventoryProduct {
		name: string;
		sku: string | null;
		unitLabel: string;
		minStock?: number;
		imageUrl?: string;
	}

	interface InventoryItem {
		id: string;
		productId: string;
		quantity: number;
		avgCost: string | number;
		product: InventoryProduct;
	}

	let { data }: {
		data: { inventory: InventoryItem[]; total: number; page: number; limit: number; q: string };
	} = $props();

	// La busqueda y el paginado son server-side: el inventario entero no entra en una pagina.
	let lastPage = $derived(Math.max(1, Math.ceil(data.total / data.limit)));
	const pageUrl = (page: number) =>
		`/inventario?q=${encodeURIComponent(data.q)}&page=${page}&limit=${data.limit}`;

	// Subtotal de las filas visibles, no del inventario completo: el total real esta en /inventario/valorizado.
	let totalValorizado = $derived(
		data.inventory.reduce((sum, item) => sum + item.quantity * Number(item.avgCost), 0)
	);

	function formatMoney(value: number): string {
		return '$' + value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	function isLowStock(item: InventoryItem): boolean {
		const minStock = item.product.minStock;
		return !!minStock && minStock > 0 && item.quantity < minStock;
	}
</script>

<div class="flex items-center justify-between space-y-2 mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Inventario</h2>
		<p class="text-muted-foreground">Consulta el stock disponible y el costo promedio de tu mercadería.</p>
	</div>
	<div class="flex items-center space-x-2">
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
</div>

<form method="GET" class="flex items-center gap-2 py-4">
	<Input
		name="q"
		placeholder="Buscar por SKU o Nombre..."
		class="max-w-sm"
		value={data.q}
	/>
	<Button type="submit" variant="secondary">Buscar</Button>
	{#if data.q}
		<Button variant="ghost" href="/inventario">Limpiar</Button>
	{/if}
	<span class="ml-auto text-sm text-muted-foreground">
		{data.total} producto{data.total === 1 ? '' : 's'}
	</span>
</form>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head class="w-12"></Table.Head>
				<Table.Head>SKU</Table.Head>
				<Table.Head>Producto</Table.Head>
				<Table.Head class="text-right">Stock Actual</Table.Head>
				<Table.Head class="text-right">Costo Promedio (WAC)</Table.Head>
				<Table.Head class="text-right">Valorizado</Table.Head>
				<Table.Head class="text-right">Estado</Table.Head>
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
					<Table.Cell class="font-medium font-mono text-sm">{item.product.sku}</Table.Cell>
					<Table.Cell>{item.product.name}</Table.Cell>
					<Table.Cell class="text-right font-bold">
						{item.quantity} 
						<span class="text-xs font-normal text-muted-foreground ml-1">{item.product.unitLabel}</span>
					</Table.Cell>
					<Table.Cell class="text-right">
						{formatMoney(Number(item.avgCost))}
					</Table.Cell>
					<Table.Cell class="text-right font-medium">
						{formatMoney(item.quantity * Number(item.avgCost))}
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if item.quantity <= 0}
							<Badge variant="destructive">Sin Stock</Badge>
						{:else if isLowStock(item)}
							<Badge variant="destructive" class="bg-red-500 hover:bg-red-600">Stock bajo</Badge>
						{:else if item.quantity < 10}
							<Badge variant="secondary" class="bg-yellow-500 hover:bg-yellow-600 text-white">Stock Bajo</Badge>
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

{#if data.total > data.limit}
	<div class="flex justify-center gap-2 mt-4">
		{#if data.page > 1}
			<Button variant="outline" href={pageUrl(data.page - 1)}>Anterior</Button>
		{/if}
		<span class="flex items-center px-4 text-sm text-muted-foreground">
			Página {data.page} de {lastPage}
		</span>
		{#if data.page < lastPage}
			<Button variant="outline" href={pageUrl(data.page + 1)}>Siguiente</Button>
		{/if}
	</div>
{/if}
