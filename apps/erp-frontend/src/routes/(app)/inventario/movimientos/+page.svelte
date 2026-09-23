<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge, type BadgeVariant } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatDateTime, formatMoney } from "$lib/format-price";

	let { data } = $props();

	const MOVEMENT_TYPES: Record<string, { label: string; variant: BadgeVariant }> = {
		PURCHASE: { label: 'Compra', variant: 'default' },
		SALE: { label: 'Venta', variant: 'secondary' },
		ADJUSTMENT: { label: 'Ajuste', variant: 'destructive' },
		RETURN: { label: 'Devolución', variant: 'secondary' },
		PRODUCTION: { label: 'Producción', variant: 'secondary' },
		COST_CORRECTION: { label: 'Corrección de Costo', variant: 'secondary' }
	};
</script>

<PageHeader title="Movimientos de Inventario" description="Historial de entradas y salidas de mercadería." back="/inventario" />

<form method="GET" class="flex items-end gap-4 mb-4">
	<div class="space-y-1">
		<label for="from-date" class="text-sm font-medium">Desde</label>
		<Input id="from-date" name="from" type="date" value={data.from} />
	</div>
	<div class="space-y-1">
		<label for="to-date" class="text-sm font-medium">Hasta</label>
		<Input id="to-date" name="to" type="date" value={data.to} />
	</div>
	<Button type="submit">Aplicar</Button>
</form>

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
			{#each data.movements as mov}
				{@const type = MOVEMENT_TYPES[mov.type]}
				<Table.Row>
					<Table.Cell class="text-sm">{formatDateTime(mov.createdAt)}</Table.Cell>
					<Table.Cell>
						<div class="font-medium">{mov.productName}</div>
						<div class="text-xs text-muted-foreground font-mono">{mov.productSku}</div>
					</Table.Cell>
					<Table.Cell>
						<Badge variant={type?.variant ?? 'secondary'}>{type?.label ?? mov.type}</Badge>
					</Table.Cell>
					<Table.Cell class="text-right font-bold">{mov.quantity}</Table.Cell>
					<Table.Cell class="text-right">{mov.unitCost === null ? '—' : formatMoney(mov.unitCost)}</Table.Cell>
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

<Pagination total={data.total} limit={data.limit} />
