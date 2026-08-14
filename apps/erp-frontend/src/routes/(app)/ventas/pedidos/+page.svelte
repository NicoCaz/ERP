<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";

	let { data } = $props();

	// La busqueda y el paginado son server-side: la lista entera no entra en una pagina.
	let lastPage = $derived(Math.max(1, Math.ceil(data.total / data.limit)));
	const pageUrl = (page: number) =>
		`/ventas/pedidos?q=${encodeURIComponent(data.q)}&page=${page}&limit=${data.limit}`;

	function formatDate(iso: string) {
		return new Date(iso).toLocaleDateString('es-AR', {
			day: '2-digit', month: '2-digit', year: 'numeric',
			hour: '2-digit', minute: '2-digit'
		});
	}
</script>

<div class="flex items-center justify-between space-y-2 mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Pedidos</h2>
		<p class="text-muted-foreground">Historial de órdenes de venta.</p>
	</div>
	{#if data.user?.role !== 'ADMIN'}
		<div class="flex items-center space-x-2">
			<Button href="/ventas/pedidos/nuevo">
				<PlusIcon class="mr-2 h-4 w-4" />
				Nuevo Pedido B2B
			</Button>
		</div>
	{/if}
</div>

<form method="GET" class="flex items-center gap-2 py-4">
	<Input
		name="q"
		placeholder="Buscar por cliente o Nro..."
		class="max-w-sm"
		value={data.q}
	/>
	<Button type="submit" variant="secondary">Buscar</Button>
	{#if data.q}
		<Button variant="ghost" href="/ventas/pedidos">Limpiar</Button>
	{/if}
	<span class="ml-auto text-sm text-muted-foreground">
		{data.total} pedido{data.total === 1 ? '' : 's'}
	</span>
</form>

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
					<Table.Cell class="text-muted-foreground">{formatDate(order.createdAt)}</Table.Cell>
					<Table.Cell class="text-right font-bold">
						${Number(order.total).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
					</Table.Cell>
					<Table.Cell class="text-right">
						{#if order.status === 'CONFIRMED'}
							<Badge variant="default" class="bg-blue-600 hover:bg-blue-700">Confirmado</Badge>
						{:else if order.status === 'DELIVERED'}
							<Badge variant="default" class="bg-green-600 hover:bg-green-700">Entregado</Badge>
						{:else if order.status === 'CANCELLED'}
							<Badge variant="destructive">Cancelado</Badge>
						{:else}
							<Badge variant="secondary">Borrador</Badge>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right">
						<Button variant="ghost" size="sm" href="/ventas/pedidos/{order.id}">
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
