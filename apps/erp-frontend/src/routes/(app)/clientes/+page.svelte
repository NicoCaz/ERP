<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";

	let { data } = $props();
	let searchQuery = $state("");

	let filteredClients = $derived(
		data.clients.filter((c: any) =>
			c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
			(c.cuit && c.cuit.includes(searchQuery))
		)
	);
</script>

<div class="flex items-center justify-between space-y-2 mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Clientes</h2>
		<p class="text-muted-foreground">Gestioná los clientes y límites de crédito B2B.</p>
	</div>
	<div class="flex items-center space-x-2">
		<Button href="/clientes/nuevo">
			<PlusIcon class="mr-2 h-4 w-4" />
			Nuevo Cliente
		</Button>
	</div>
</div>

<div class="flex items-center py-4">
	<Input
		placeholder="Buscar por nombre o CUIT..."
		class="max-w-sm"
		bind:value={searchQuery}
	/>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Nombre</Table.Head>
				<Table.Head>CUIT</Table.Head>
				<Table.Head>Límite Crédito</Table.Head>
				<Table.Head>Estado</Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each filteredClients as client}
				<Table.Row>
					<Table.Cell class="font-medium">
						{client.name}
						{#if client.businessName}
							<br /><span class="text-xs text-muted-foreground">{client.businessName}</span>
						{/if}
					</Table.Cell>
					<Table.Cell>{client.cuit || '-'}</Table.Cell>
					<Table.Cell>
						{#if client.unlimitedCredit}
							<Badge variant="outline">Ilimitado</Badge>
						{:else}
							${Number(client.creditLimit).toLocaleString('es-AR')}
						{/if}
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
