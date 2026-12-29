<script lang="ts">
	import SortHeader from "$lib/components/sort-header.svelte";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import ActiveBadge from "$lib/components/active-badge.svelte";
	import { formatMoney } from "$lib/format-price";

	// La busqueda y el paginado son server-side: la lista entera no entra en una pagina.
	let { data } = $props();
</script>

<PageHeader title="Clientes" description="Gestioná los clientes y sus cuentas corrientes B2B." class="mb-4">
	<Button href="/clientes/nuevo">
		<PlusIcon class="mr-2 h-4 w-4" />
		Nuevo Cliente
	</Button>
</PageHeader>

<SearchForm placeholder="Buscar por nombre o CUIT..." total={data.total} noun="cliente" />

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head><SortHeader label="Nombre" /></Table.Head>
				<Table.Head><SortHeader label="CUIT" column="cuit" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Saldo Cta. Cte." column="balance" /></Table.Head>
				<Table.Head><SortHeader label="Estado" column="active" /></Table.Head>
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
					<Table.Cell class="text-right tabular-nums {Number(client.balance) > 0 ? 'font-semibold text-destructive' : ''}">{formatMoney(client.balance)}</Table.Cell>
					<Table.Cell><ActiveBadge active={client.isActive} /></Table.Cell>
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

<Pagination total={data.total} limit={data.limit} />
