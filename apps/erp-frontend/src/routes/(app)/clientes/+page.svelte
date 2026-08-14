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
		`/clientes?q=${encodeURIComponent(data.q)}&page=${page}&limit=${data.limit}`;
</script>

<div class="flex items-center justify-between space-y-2 mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Clientes</h2>
		<p class="text-muted-foreground">Gestioná los clientes y sus cuentas corrientes B2B.</p>
	</div>
	<div class="flex items-center space-x-2">
		<Button href="/clientes/nuevo">
			<PlusIcon class="mr-2 h-4 w-4" />
			Nuevo Cliente
		</Button>
	</div>
</div>

<form method="GET" class="flex items-center gap-2 py-4">
	<Input
		name="q"
		placeholder="Buscar por nombre o CUIT..."
		class="max-w-sm"
		value={data.q}
	/>
	<Button type="submit" variant="secondary">Buscar</Button>
	{#if data.q}
		<Button variant="ghost" href="/clientes">Limpiar</Button>
	{/if}
	<span class="ml-auto text-sm text-muted-foreground">
		{data.total} cliente{data.total === 1 ? '' : 's'}
	</span>
</form>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Nombre</Table.Head>
				<Table.Head>CUIT</Table.Head>
				<Table.Head>Saldo Cta. Cte.</Table.Head>
				<Table.Head>Estado</Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.clients as client}
				<Table.Row>
					<Table.Cell class="font-medium">
						{client.name}
						{#if client.businessName}
							<br /><span class="text-xs text-muted-foreground">{client.businessName}</span>
						{/if}
					</Table.Cell>
					<Table.Cell>{client.cuit || '-'}</Table.Cell>
					<Table.Cell>
						${Number(client.balance || 0).toLocaleString('es-AR')}
					</Table.Cell>
					<Table.Cell>
						{#if client.isActive}
							<Badge variant="default" class="bg-green-600 hover:bg-green-700">Activo</Badge>
						{:else}
							<Badge variant="secondary">Inactivo</Badge>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right">
						<Button variant="ghost" size="sm" href="/clientes/{client.id}">
							Ver / Editar
						</Button>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={5} class="h-24 text-center">
						No se encontraron clientes.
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
