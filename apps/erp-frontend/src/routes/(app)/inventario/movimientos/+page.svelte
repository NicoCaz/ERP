<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";

	interface InventoryMovement {
		id: string;
		createdAt: string;
		productName: string;
		productSku: string;
		type: string;
		quantity: number;
		unitCost: number;
		username: string;
		reference: string;
	}

	interface PageData {
		movements: InventoryMovement[];
		total: number;
		from: string;
		to: string;
		page: number;
		limit: number;
	}

	let { data }: { data: PageData } = $props();

	let fromDate = $state(data.from);
	let toDate = $state(data.to);
	let productFilter = $state('');

	let filteredMovements = $derived(
		productFilter
			? data.movements.filter(m =>
					m.productName.toLowerCase().includes(productFilter.toLowerCase()) ||
					m.productSku.toLowerCase().includes(productFilter.toLowerCase())
				)
			: data.movements
	);

	function applyFilter() {
		const params = new URLSearchParams({ from: fromDate, to: toDate });
		window.location.href = `/inventario/movimientos?${params.toString()}`;
	}

	function formatDate(dateStr: string): string {
		return new Date(dateStr).toLocaleDateString('es-AR', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function formatMoney(value: number | null | undefined): string {
		if (value === null || value === undefined) return '—';
		return '$' + value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	function translateType(type: string): string {
		const map: Record<string, string> = {
			PURCHASE: 'Compra',
			SALE: 'Venta',
			ADJUSTMENT: 'Ajuste',
			RETURN: 'Devolución',
			PRODUCTION: 'Producción',
			COST_CORRECTION: 'Corrección de Costo'
		};
		return map[type] || type;
	}

	function typeBadgeVariant(type: string): 'default' | 'secondary' | 'destructive' {
		switch (type) {
			case 'PURCHASE': return 'default';
			case 'SALE': return 'secondary';
			case 'ADJUSTMENT': return 'destructive';
			default: return 'secondary';
		}
	}
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/inventario">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Movimientos de Inventario</h2>
		<p class="text-muted-foreground">Historial de entradas y salidas de mercadería.</p>
	</div>
</div>

<div class="flex items-end gap-4 mb-4">
	<div class="space-y-1">
		<label for="from-date" class="text-sm font-medium">Desde</label>
		<Input id="from-date" type="date" bind:value={fromDate} />
	</div>
	<div class="space-y-1">
		<label for="to-date" class="text-sm font-medium">Hasta</label>
		<Input id="to-date" type="date" bind:value={toDate} />
	</div>
	<div class="space-y-1">
		<label for="product-filter" class="text-sm font-medium">Producto</label>
		<Input id="product-filter" placeholder="Filtrar por producto..." bind:value={productFilter} />
	</div>
	<Button onclick={applyFilter}>Aplicar</Button>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Fecha</Table.Head>
				<Table.Head>Producto</Table.Head>
				<Table.Head>Tipo</Table.Head>
				<Table.Head class="text-right">Cantidad</Table.Head>
				<Table.Head class="text-right">Costo Unitario</Table.Head>
				<Table.Head>Usuario</Table.Head>
				<Table.Head>Referencia</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each filteredMovements as mov}
				<Table.Row>
					<Table.Cell class="text-sm">{formatDate(mov.createdAt)}</Table.Cell>
					<Table.Cell>
						<div class="font-medium">{mov.productName}</div>
						<div class="text-xs text-muted-foreground font-mono">{mov.productSku}</div>
					</Table.Cell>
					<Table.Cell>
						<Badge variant={typeBadgeVariant(mov.type)}>{translateType(mov.type)}</Badge>
					</Table.Cell>
					<Table.Cell class="text-right font-bold">{mov.quantity}</Table.Cell>
					<Table.Cell class="text-right">{formatMoney(mov.unitCost)}</Table.Cell>
					<Table.Cell class="text-sm">{mov.username}</Table.Cell>
					<Table.Cell class="text-sm text-muted-foreground">{mov.reference || '-'}</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={7} class="h-24 text-center">
						No se encontraron movimientos en el período seleccionado.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

{#if data.total > data.limit}
	<div class="flex justify-center gap-2 mt-4">
		{#if data.page > 1}
			<Button variant="outline" href={`/inventario/movimientos?from=${data.from}&to=${data.to}&page=${data.page - 1}&limit=${data.limit}`}>
				Anterior
			</Button>
		{/if}
		<span class="flex items-center px-4 text-sm text-muted-foreground">
			Página {data.page} de {Math.ceil(data.total / data.limit)}
		</span>
		{#if data.page * data.limit < data.total}
			<Button variant="outline" href={`/inventario/movimientos?from=${data.from}&to=${data.to}&page=${data.page + 1}&limit=${data.limit}`}>
				Siguiente
			</Button>
		{/if}
	</div>
{/if}
