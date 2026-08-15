<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import { formatPriceUpdated } from "$lib/format-price";

	let { data } = $props();

	// La busqueda y el paginado son server-side: el catalogo entero no entra en una pagina.
	let lastPage = $derived(Math.max(1, Math.ceil(data.total / data.limit)));
	const pageUrl = (page: number) =>
		`/catalogo/productos?q=${encodeURIComponent(data.q)}&page=${page}&limit=${data.limit}`;

	type PriceRow = {
		price: string | number;
		updatedAt?: Date | string | null;
		priceTier?: { isDefault?: boolean } | null;
	};

	function findPrice(product: { prices?: PriceRow[] }, wholesale: boolean): PriceRow | undefined {
		return product.prices?.find((p) => (wholesale ? !p.priceTier?.isDefault : Boolean(p.priceTier?.isDefault)));
	}

	function formatMoney(value: string | number): string {
		return `$${Number(value).toLocaleString('es-AR')}`;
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

<form method="GET" class="flex items-center gap-2 py-4">
	<Input
		name="q"
		placeholder="Buscar por SKU o Nombre..."
		class="max-w-sm"
		value={data.q}
	/>
	<Button type="submit" variant="secondary">Buscar</Button>
	{#if data.q}
		<Button variant="ghost" href="/catalogo/productos">Limpiar</Button>
	{/if}
	<span class="ml-auto text-sm text-muted-foreground">
		{data.total} producto{data.total === 1 ? '' : 's'}
	</span>
</form>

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
			{#each data.products as product (product.id)}
				{@const retail = findPrice(product, false)}
				{@const wholesale = findPrice(product, true)}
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
					<Table.Cell>
						{#if retail}
							<div class="font-medium">{formatMoney(retail.price)}</div>
							<div class="text-xs text-muted-foreground" title="Última modificación del precio minorista">
								act. {formatPriceUpdated(retail.updatedAt)}
							</div>
						{:else}
							<span class="text-muted-foreground">-</span>
						{/if}
					</Table.Cell>
					<Table.Cell>
						{#if wholesale}
							<div class="font-medium">{formatMoney(wholesale.price)}</div>
							<div class="text-xs text-muted-foreground" title="Última modificación del precio mayorista">
								act. {formatPriceUpdated(wholesale.updatedAt)}
							</div>
						{:else}
							<span class="text-muted-foreground">-</span>
						{/if}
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
