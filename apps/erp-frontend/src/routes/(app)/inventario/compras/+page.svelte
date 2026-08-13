<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PlusIcon from "@lucide/svelte/icons/plus";

	interface PurchaseRecord {
		id: string;
		createdAt: string;
		productName: string;
		productSku: string;
		barcode?: string;
		quantity: number;
		unitCost: number;
		subtotal: number;
		username: string;
		reference: string;
	}

	interface PageData {
		purchases: PurchaseRecord[];
		total: number;
		from: string;
		to: string;
		page: number;
		limit: number;
	}

	let { data }: { data: PageData } = $props();

	let fromDate = $state(data.from);
	let toDate = $state(data.to);

	function applyFilter() {
		const params = new URLSearchParams({ from: fromDate, to: toDate });
		window.location.href = `/inventario/compras?${params.toString()}`;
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

	function formatMoney(value: number): string {
		return '$' + value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}
</script>

<div class="flex items-center justify-between mb-6">
	<div class="flex items-center space-x-4">
		<Button variant="outline" size="icon" href="/inventario">
			<ChevronLeftIcon class="h-4 w-4" />
		</Button>
		<div>
			<h2 class="text-3xl font-bold tracking-tight">Compras</h2>
			<p class="text-muted-foreground">Historial de ingresos de mercadería por compra.</p>
		</div>
	</div>
	<Button href="/inventario/compras/nuevo">
		<PlusIcon class="mr-2 h-4 w-4" />
		Registrar Compra
	</Button>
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
	<Button onclick={applyFilter}>Aplicar</Button>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Fecha/Hora</Table.Head>
				<Table.Head>Producto</Table.Head>
				<Table.Head class="text-right">Cantidad</Table.Head>
				<Table.Head class="text-right">Costo Unitario</Table.Head>
				<Table.Head class="text-right">Subtotal</Table.Head>
				<Table.Head>Usuario</Table.Head>
				<Table.Head>Referencia</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.purchases as purchase}
				<Table.Row>
					<Table.Cell class="text-sm">{formatDate(purchase.createdAt)}</Table.Cell>
					<Table.Cell>
						<div class="font-medium">{purchase.productName}</div>
						<div class="text-xs text-muted-foreground font-mono">
							{purchase.productSku}{purchase.barcode ? ` / ${purchase.barcode}` : ''}
						</div>
					</Table.Cell>
					<Table.Cell class="text-right font-bold">{purchase.quantity}</Table.Cell>
					<Table.Cell class="text-right">{formatMoney(purchase.unitCost)}</Table.Cell>
					<Table.Cell class="text-right font-medium">{formatMoney(purchase.subtotal)}</Table.Cell>
					<Table.Cell class="text-sm">{purchase.username}</Table.Cell>
					<Table.Cell class="text-sm text-muted-foreground">{purchase.reference || '-'}</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={7} class="h-24 text-center">
						No se encontraron compras en el período seleccionado.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

{#if data.total > data.limit}
	<div class="flex justify-center gap-2 mt-4">
		{#if data.page > 1}
			<Button variant="outline" href={`/inventario/compras?from=${data.from}&to=${data.to}&page=${data.page - 1}&limit=${data.limit}`}>
				Anterior
			</Button>
		{/if}
		<span class="flex items-center px-4 text-sm text-muted-foreground">
			Página {data.page} de {Math.ceil(data.total / data.limit)}
		</span>
		{#if data.page * data.limit < data.total}
			<Button variant="outline" href={`/inventario/compras?from=${data.from}&to=${data.to}&page=${data.page + 1}&limit=${data.limit}`}>
				Siguiente
			</Button>
		{/if}
	</div>
{/if}
