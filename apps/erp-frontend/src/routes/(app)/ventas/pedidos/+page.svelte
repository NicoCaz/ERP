<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge, type BadgeVariant } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import FileTextIcon from "@lucide/svelte/icons/file-text";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import { formatDateTime, formatMoney } from "$lib/format-price";

	// La busqueda y el paginado son server-side: la lista entera no entra en una pagina.
	let { data } = $props();

	const STATUS: Record<string, { label: string; variant: BadgeVariant; class?: string }> = {
		PENDING: { label: 'Borrador', variant: 'secondary' },
		CONFIRMED: { label: 'Confirmado', variant: 'default', class: 'bg-blue-600 hover:bg-blue-700' },
		DELIVERED: { label: 'Entregado', variant: 'default', class: 'bg-green-600 hover:bg-green-700' },
		CANCELLED: { label: 'Cancelado', variant: 'destructive' }
	};
</script>

<PageHeader title="Pedidos" description="Historial de órdenes de venta." class="mb-4">
	<Button variant="outline" href="/ventas/resumen">
		<FileTextIcon class="mr-2 h-4 w-4" />
		Resumen del día
	</Button>
	{#if data.user?.role !== 'ADMIN'}
		<Button href="/ventas/pedidos/nuevo">
			<PlusIcon class="mr-2 h-4 w-4" />
			Nuevo Pedido B2B
		</Button>
	{/if}
</PageHeader>

<SearchForm placeholder="Buscar por cliente o Nro..." total={data.total} noun="pedido" />

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Nro Orden (ID)</Table.Head>
				<Table.Head>Cliente</Table.Head>
				<Table.Head>Fecha</Table.Head>
				<Table.Head class="text-right">Total ($)</Table.Head>
				<Table.Head class="text-right">Estado</Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.orders as order}
				<Table.Row>
					<Table.Cell class="font-medium font-mono text-xs">{order.id.split('-')[0].toUpperCase()}</Table.Cell>
					<Table.Cell>
						{order.client.businessName || order.client.name}
					</Table.Cell>
					<Table.Cell class="text-muted-foreground">{formatDateTime(order.createdAt)}</Table.Cell>
					<Table.Cell class="text-right font-bold">
						{formatMoney(order.total)}
					</Table.Cell>
					<Table.Cell class="text-right">
						{@const status = STATUS[order.status] ?? STATUS.PENDING}
						<Badge variant={status.variant} class={status.class}>{status.label}</Badge>
					</Table.Cell>
					<Table.Cell class="text-right">
						<Button variant="ghost" size="sm" href="/ventas/pedidos/{order.id}" target="_blank">
							Ver / Imprimir
						</Button>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={6} class="h-24 text-center">
						No se encontraron pedidos.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

<Pagination total={data.total} limit={data.limit} />
