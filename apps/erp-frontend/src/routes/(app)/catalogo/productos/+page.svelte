<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";

	let { data } = $props();
	let searchQuery = $state("");

	let filteredProducts = $derived(
		data.products.filter((p: any) =>
			p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
			(p.sku ?? '').toLowerCase().includes(searchQuery.toLowerCase())
		)
	);

	function getDefaultPrice(product: any) {
		const priceItem = product.prices?.find((p: any) => p.priceTier?.isDefault);
		return priceItem ? `$${Number(priceItem.price).toLocaleString('es-AR')}` : '-';
	}

	function getWholesalePrice(product: any) {
		const priceItem = product.prices?.find((p: any) => !p.priceTier?.isDefault);
		return priceItem ? `$${Number(priceItem.price).toLocaleString('es-AR')}` : '-';
	}
</script>

<div class="flex items-center justify-between space-y-2 mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Productos</h2>
		<p class="text-muted-foreground">Administrá el catálogo de productos disponibles para la venta.</p>
	</div>
	<div class="flex items-center space-x-2">
		<Button href="/catalogo/productos/nuevo">
			<PlusIcon class="mr-2 h-4 w-4" />
			Nuevo Producto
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
				<Table.Head>Nombre</Table.Head>
				<Table.Head>Categoría</Table.Head>
				<Table.Head>Precio Minorista</Table.Head>
				<Table.Head>Precio Mayorista</Table.Head>
				<Table.Head class="text-right">Stock Actual</Table.Head>
				<Table.Head>Estado</Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each filteredProducts as product}
				<Table.Row>
					<Table.Cell class="font-medium font-mono text-sm">{product.sku}</Table.Cell>
					<Table.Cell>{product.name}</Table.Cell>
					<Table.Cell>
						{#if product.category}
							<Badge variant="outline">{product.category.name}</Badge>
						{:else}
							<span class="text-muted-foreground">-</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="font-medium">
						{getDefaultPrice(product)}
					</Table.Cell>
					<Table.Cell class="font-medium">
						{getWholesalePrice(product)}
					</Table.Cell>
					<Table.Cell class="text-right font-semibold">
						{product.inventory?.quantity ?? 0}
						<span class="text-xs font-normal text-muted-foreground ml-1">{product.unitLabel}</span>
					</Table.Cell>
					<Table.Cell>
						{#if product.isActive}
							<Badge variant="default" class="bg-green-600 hover:bg-green-700">Activo</Badge>
						{:else}
							<Badge variant="secondary">Inactivo</Badge>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right">
						<Button variant="ghost" size="sm" href="/catalogo/productos/{product.id}">
							Ver / Editar
						</Button>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={8} class="h-24 text-center">
						No se encontraron productos.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
