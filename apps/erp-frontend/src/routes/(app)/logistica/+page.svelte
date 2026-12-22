<script lang="ts">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { todayInArgentina } from '$lib/pos-invoicing';
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TruckIcon from "@lucide/svelte/icons/truck";
	import UserIcon from "@lucide/svelte/icons/user";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import ActiveBadge from "$lib/components/active-badge.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import SortHeader from "$lib/components/sort-header.svelte";
	import { listParams } from "$lib/list-params";
	import { matchesQuery, sortRows } from "$lib/table-sort";
	import { formatDate } from "$lib/format-price";
	import { ROUTE_STATUS } from "./route-status";
	import OrderPicker from "./order-picker.svelte";

	// Hojas de ruta: busqueda, orden y paginado server-side. Repartidores: lista entera, client-side.
	let { data, form } = $props();

	const activeTab = $derived(page.url.searchParams.get('tab') === 'drivers' ? 'drivers' : 'routes');

	const lp = $derived(listParams(page.url));
	const DRIVER_SORTS: Record<string, (d: (typeof data.drivers)[number]) => unknown> = {
		driver_name: (d) => d.name,
		driver_phone: (d) => d.phone,
		driver_active: (d) => d.isActive
	};
	const drivers = $derived(sortRows(data.drivers.filter((d) => matchesQuery(lp.q, d.name, d.phone)), DRIVER_SORTS[lp.order], lp.sort));
	const activeDrivers = $derived(data.drivers.filter((d) => d.isActive));
	let selectedOrderIds = $state<string[]>([]);
	let showCreateDriver = $state(false);

	function selectTab(tab: 'routes' | 'drivers') {
		const url = new URL(page.url);
		// Search and sort belong to the tab's table.
		for (const key of ['q', 'order', 'sort', 'page']) url.searchParams.delete(key);
		url.searchParams.set('tab', tab);
		goto(url, { replaceState: true, keepFocus: true, noScroll: true });
	}

	const today = todayInArgentina();

	let submitting = $state(false);
	const submit: SubmitFunction = ({ cancel }) => {
		if (submitting) return cancel();
		submitting = true;
		return async ({ result, update }) => {
			try {
				await update();
				if (result.type === 'success') {
					showCreateDriver = false;
				}
			} finally {
				submitting = false;
			}
		};
	};
</script>

<PageHeader title="Repartos" description="Elegí los pedidos, quién los lleva, y seguí cada salida.">
	{#if activeTab === 'drivers'}
		<Button onclick={() => (showCreateDriver = !showCreateDriver)}>
			<PlusIcon class="mr-2 h-4 w-4" />
			Nuevo Repartidor
		</Button>
	{/if}
</PageHeader>

{#if form?.error}
	<p class="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 print:hidden" role="alert">
		{form.error}
	</p>
{/if}

<!-- Tabs -->
<div class="flex space-x-2 border-b mb-6">
	<button
		class="px-4 py-2 font-semibold text-sm border-b-2 transition-colors {activeTab === 'routes' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}"
		onclick={() => { selectTab('routes'); }}
	>
		<TruckIcon class="inline-block mr-1 h-4 w-4" />
		Repartos
	</button>
	<button
		class="px-4 py-2 font-semibold text-sm border-b-2 transition-colors {activeTab === 'drivers' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}"
		onclick={() => { selectTab('drivers'); showCreateDriver = false; }}
	>
		<UserIcon class="inline-block mr-1 h-4 w-4" />
		Repartidores
	</button>
</div>

{#if activeTab === 'routes'}
	<section class="mb-8 max-w-2xl rounded-lg border bg-card p-4 sm:p-6">
		<h2 class="text-lg font-bold">Pedidos para entregar ({data.unassignedOrders.length})</h2>
		{#if data.unassignedOrders.length === 0}
			<p class="mt-1 text-sm text-muted-foreground">No hay pedidos esperando. Aparecen acá cuando confirmás un pedido; las ventas de mostrador no se reparten.</p>
		{:else}
			<p class="mb-4 mt-1 text-sm text-muted-foreground">Marcá los que salen juntos. Los más viejos van primero.</p>
			<form method="POST" use:enhance={submit} action="?/createRoute" class="space-y-4">
				<OrderPicker orders={data.unassignedOrders} bind:selected={selectedOrderIds} />

				{#if activeDrivers.length === 0}
					<p class="text-sm">Para armar el reparto falta <button type="button" class="underline" onclick={() => { selectTab('drivers'); showCreateDriver = true; }}>cargar un repartidor</button>.</p>
				{:else}
					<div class="grid grid-cols-2 gap-4">
						<div class="space-y-1">
							<label for="routeDriver" class="text-sm font-medium">¿Quién lo lleva?</label>
							<select
								id="routeDriver"
								name="driverId"
								class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
								required
							>
								{#if activeDrivers.length > 1}<option value="">Elegí...</option>{/if}
								{#each activeDrivers as driver (driver.id)}
									<option value={driver.id}>{driver.name}</option>
								{/each}
							</select>
						</div>
						<div class="space-y-1">
							<label for="routeDate" class="text-sm font-medium">¿Qué día?</label>
							<Input type="date" id="routeDate" name="date" value={today} class="h-10" required />
						</div>
					</div>

					<details class="text-sm">
						<summary class="cursor-pointer text-muted-foreground">Patente e indicaciones (opcional)</summary>
						<div class="mt-3 space-y-3">
							<Input type="text" name="vehiclePlate" placeholder="Patente, ej: AB123CD" aria-label="Patente del vehículo" />
							<textarea
								name="notes"
								placeholder="Indicaciones para el repartidor..."
								aria-label="Indicaciones para el repartidor"
								class="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							></textarea>
						</div>
					</details>

					<Button type="submit" class="h-11 w-full sm:w-auto" disabled={submitting || selectedOrderIds.length === 0}>
						{selectedOrderIds.length === 0 ? 'Marcá al menos un pedido' : `Armar reparto (${selectedOrderIds.length})`}
					</Button>
				{/if}
			</form>
		{/if}
	</section>

	<h2 class="text-lg font-bold">Repartos armados</h2>
	<SearchForm placeholder="Buscar por repartidor o patente..." total={data.total} noun="reparto" preserveParams={["tab", "limit"]} />

	<div class="rounded-md border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head><SortHeader label="Fecha" defaultDesc /></Table.Head>
					<Table.Head><SortHeader label="Repartidor" column="driver" /></Table.Head>
					<Table.Head><SortHeader label="Patente" column="plate" /></Table.Head>
					<Table.Head><SortHeader label="Pedidos" column="orders" /></Table.Head>
					<Table.Head class="text-right"><SortHeader label="Estado" column="status" /></Table.Head>
					<Table.Head class="text-right">Acciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.routes as route}
					<Table.Row>
						<!-- On a phone the button at the end of the row is off screen. -->
						<Table.Cell class="font-bold"><a href="/logistica/hojas/{route.id}" class="underline">{formatDate(route.date, 'UTC')}</a></Table.Cell>
						<Table.Cell>{route.driver.name}</Table.Cell>
						<Table.Cell class="font-mono text-muted-foreground">{route.vehiclePlate || 'N/A'}</Table.Cell>
						<Table.Cell>
							<Badge variant="secondary">
								{route.orders.length}
							</Badge>
						</Table.Cell>
						<Table.Cell class="text-right">
							{@const status = ROUTE_STATUS[route.status] ?? ROUTE_STATUS.CANCELLED}
							<Badge variant={status.variant} class={status.class}>{status.label}</Badge>
						</Table.Cell>
						<Table.Cell class="text-right">
							<Button variant="ghost" size="sm" href="/logistica/hojas/{route.id}">
								Ver hoja
							</Button>
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row>
						<Table.Cell colspan={6} class="h-24 text-center">
							{lp.q ? 'Ningún reparto coincide con la búsqueda.' : 'Todavía no armaste ningún reparto.'}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
		<Pagination total={data.total} limit={data.limit} class="border-t p-3 mt-0" />
	</div>
{:else}
	<SearchForm placeholder="Buscar por nombre o contacto..." total={drivers.length} noun="repartidor" preserveParams={["tab"]} />

	{#if showCreateDriver}
		<div class="border rounded-lg p-6 bg-card mb-6 max-w-md">
			<h3 class="text-lg font-bold mb-4">Nuevo Repartidor</h3>
			<form method="POST" use:enhance={submit} action="?/createDriver" class="space-y-4">
				<div class="space-y-1">
					<label for="driverName" class="text-sm font-medium">Nombre Completo</label>
					<Input type="text" id="driverName" name="name" placeholder="Ej: Juan Pérez" required />
				</div>
				<div class="space-y-1">
					<label for="driverPhone" class="text-sm font-medium">Teléfono / Contacto</label>
					<Input type="text" id="driverPhone" name="phone" placeholder="Ej: 1122334455" />
				</div>
				<div class="flex space-x-2 pt-2">
					<Button type="submit" disabled={submitting}>Guardar Chofer</Button>
					<Button variant="outline" type="button" onclick={() => showCreateDriver = false}>Cancelar</Button>
				</div>
			</form>
		</div>
	{/if}

	<div class="rounded-md border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head><SortHeader label="Nombre" column="driver_name" /></Table.Head>
					<Table.Head><SortHeader label="Contacto" column="driver_phone" /></Table.Head>
					<Table.Head class="text-right"><SortHeader label="Estado" column="driver_active" /></Table.Head>
					<Table.Head class="text-right">Acciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each drivers as driver}
					<Table.Row>
						<Table.Cell class="font-bold">{driver.name}</Table.Cell>
						<Table.Cell class="text-muted-foreground">{driver.phone || 'N/A'}</Table.Cell>
						<Table.Cell class="text-right">
							<ActiveBadge active={driver.isActive} />
						</Table.Cell>
						<Table.Cell class="text-right">
							<form method="POST" use:enhance={submit} action="?/updateDriverStatus" class="inline">
								<input type="hidden" name="id" value={driver.id} />
								<input type="hidden" name="isActive" value={!driver.isActive} />
								<Button type="submit" disabled={submitting} variant="ghost" size="sm">
									{driver.isActive ? 'Desactivar' : 'Activar'}
								</Button>
							</form>
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row>
						<Table.Cell colspan={4} class="h-24 text-center">
							No se encontraron repartidores registrados.
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}
