<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import PackageIcon from "@lucide/svelte/icons/package";

	let { data } = $props();
	let searchQuery = $state("");

	let filteredInventory = $derived(
		data.inventory.filter((item: any) =>
			item.product.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
			item.product.sku.toLowerCase().includes(searchQuery.toLowerCase())
		)
	);
</script>

<div class="flex items-center justify-between space-y-2 mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Inventario</h2>
		<p class="text-muted-foreground">Consulta el stock disponible y el costo promedio de tu mercadería.</p>
	</div>
	<div class="flex items-center space-x-2">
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

<div class="flex items-center py-4">
	<Input
		placeholder="Buscar por SKU o Nombre..."
		class="max-w-sm"
		bind:value={searchQuery}
	/>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>SKU</Table.Head>
				<Table.Head>Producto</Table.Head>
				<Table.Head class="text-right">Stock Actual</Table.Head>
				<Table.Head class="text-right">Costo Promedio (WAC)</Table.Head>
				<Table.Head class="text-right">Estado</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each filteredInventory as item}
				<Table.Row>
					<Table.Cell class="font-medium font-mono text-sm">{item.product.sku}</Table.Cell>
					<Table.Cell>{item.product.name}</Table.Cell>
					<Table.Cell class="text-right font-bold">
						{item.quantity} 
						<span class="text-xs font-normal text-muted-foreground ml-1">{item.product.unitLabel}</span>
					</Table.Cell>
					<Table.Cell class="text-right">
						${Number(item.avgCost).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if item.quantity <= 0}
							<Badge variant="destructive">Sin Stock</Badge>
						{:else if item.quantity < 10}
							<Badge variant="secondary" class="bg-yellow-500 hover:bg-yellow-600 text-white">Stock Bajo</Badge>
						{:else}
							<Badge variant="default" class="bg-green-600 hover:bg-green-700">Óptimo</Badge>
						{/if}
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={5} class="h-24 text-center">
						No se encontraron productos en el inventario.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
