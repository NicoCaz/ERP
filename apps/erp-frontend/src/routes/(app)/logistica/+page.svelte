<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TruckIcon from "@lucide/svelte/icons/truck";
	import UserIcon from "@lucide/svelte/icons/user";

	let { data } = $props();

	// El paginado de hojas de ruta es server-side.
	let lastPage = $derived(Math.max(1, Math.ceil(data.total / data.limit)));
	const pageUrl = (page: number) => `/logistica?page=${page}&limit=${data.limit}`;

	let activeTab = $state<'routes' | 'drivers'>('routes');
	let showCreateRoute = $state(false);
	let showCreateDriver = $state(false);

	// Create Route Form State
	let routeDate = $state(new Date().toISOString().split('T')[0]);
	let routeDriverId = $state("");
	let routePlate = $state("");
	let routeNotes = $state("");
	let selectedOrderIds = $state<string[]>([]);

	// Create Driver Form State
	let driverName = $state("");
	let driverPhone = $state("");

	function formatDate(iso: string) {
		// timeZone: 'UTC' — the date is a date-only value (no time-of-day meaning);
		// formatting in the viewer's local zone can shift it a day either way.
		return new Date(iso).toLocaleDateString('es-AR', {
			day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC'
		});
	}

	function toggleOrderSelection(orderId: string) {
		if (selectedOrderIds.includes(orderId)) {
			selectedOrderIds = selectedOrderIds.filter(id => id !== orderId);
		} else {
			selectedOrderIds = [...selectedOrderIds, orderId];
		}
	}
</script>

<div class="flex items-center justify-between space-y-2 mb-6">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Logística y Despacho</h2>
		<p class="text-muted-foreground">Gestioná las hojas de ruta y el personal de reparto.</p>
	</div>
	<div class="flex items-center space-x-2">
		{#if activeTab === 'routes'}
			<Button onclick={() => { showCreateRoute = !showCreateRoute; showCreateDriver = false; }}>
				<PlusIcon class="mr-2 h-4 w-4" />
				Nueva Hoja de Ruta
			</Button>
		{:else}
			<Button onclick={() => { showCreateDriver = !showCreateDriver; showCreateRoute = false; }}>
				<PlusIcon class="mr-2 h-4 w-4" />
				Nuevo Repartidor
			</Button>
		{/if}
	</div>
</div>

<!-- Tabs -->
<div class="flex space-x-2 border-b mb-6">
	<button
		class="px-4 py-2 font-semibold text-sm border-b-2 transition-colors {activeTab === 'routes' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}"
		onclick={() => { activeTab = 'routes'; showCreateRoute = false; }}
	>
		<TruckIcon class="inline-block mr-1 h-4 w-4" />
		Hojas de Ruta
	</button>
	<button
		class="px-4 py-2 font-semibold text-sm border-b-2 transition-colors {activeTab === 'drivers' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}"
		onclick={() => { activeTab = 'drivers'; showCreateDriver = false; }}
	>
		<UserIcon class="inline-block mr-1 h-4 w-4" />
		Repartidores
	</button>
</div>

{#if activeTab === 'routes'}
	{#if showCreateRoute}
		<div class="border rounded-lg p-6 bg-card mb-6 max-w-2xl">
			<h3 class="text-lg font-bold mb-4">Nueva Hoja de Ruta</h3>
			<form method="POST" action="?/createRoute" class="space-y-4">
				<input type="hidden" name="orderIds" value={JSON.stringify(selectedOrderIds)} />
				
				<div class="grid grid-cols-2 gap-4">
					<div class="space-y-1">
						<label for="routeDate" class="text-sm font-medium">Fecha de Reparto</label>
						<Input type="date" id="routeDate" name="date" bind:value={routeDate} required />
					</div>
					<div class="space-y-1">
						<label for="routeDriver" class="text-sm font-medium">Repartidor / Chofer</label>
						<select
							id="routeDriver"
							name="driverId"
							class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
							bind:value={routeDriverId}
							required
						>
							<option value="">Seleccione...</option>
							{#each data.drivers.filter(d => d.isActive) as driver}
								<option value={driver.id}>{driver.name}</option>
							{/each}
						</select>
					</div>
				</div>

				<div class="space-y-1">
					<label for="vehiclePlate" class="text-sm font-medium">Patente del Vehículo</label>
					<Input type="text" id="vehiclePlate" name="vehiclePlate" placeholder="Ej: AB123CD" bind:value={routePlate} />
				</div>

				<div class="space-y-1">
					<label for="routeNotes" class="text-sm font-medium">Notas / Instrucciones</label>
					<textarea
						id="routeNotes"
						name="notes"
						placeholder="Indicaciones adicionales para el reparto..."
						class="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
						bind:value={routeNotes}
					></textarea>
				</div>

				<!-- Order Assignment Selection -->
				<div class="space-y-2 pt-2">
					<span class="text-sm font-semibold text-muted-foreground uppercase tracking-wider block">Asignar Pedidos Confirmados</span>
					{#if data.unassignedOrders.length === 0}
						<p class="text-sm text-muted-foreground italic">No hay pedidos confirmados pendientes de entrega.</p>
					{:else}
						<div class="border rounded-md max-h-60 overflow-y-auto divide-y">
							{#each data.unassignedOrders as order}
								<label class="flex items-center space-x-3 p-3 hover:bg-muted/50 cursor-pointer text-sm">
									<input
										type="checkbox"
										checked={selectedOrderIds.includes(order.id)}
										onchange={() => toggleOrderSelection(order.id)}
										class="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4"
									/>
									<div class="flex-1">
										<p class="font-bold">{order.client.businessName || order.client.name}</p>
										<p class="text-xs text-muted-foreground font-mono">Orden: {order.id.split('-')[0].toUpperCase()} — Total: ${Number(order.total).toLocaleString('es-AR')}</p>
									</div>
								</label>
							{/each}
						</div>
					{/if}
				</div>

				<div class="flex space-x-2 pt-2">
					<Button type="submit">Guardar Hoja de Ruta</Button>
					<Button variant="outline" type="button" onclick={() => showCreateRoute = false}>Cancelar</Button>
				</div>
			</form>
		</div>
	{/if}

	<div class="rounded-md border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Fecha</Table.Head>
					<Table.Head>Repartidor</Table.Head>
					<Table.Head>Patente</Table.Head>
					<Table.Head>Pedidos</Table.Head>
					<Table.Head class="text-right">Estado</Table.Head>
					<Table.Head class="text-right">Acciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.routes as route}
					<Table.Row>
						<Table.Cell class="font-bold">{formatDate(route.date)}</Table.Cell>
						<Table.Cell>{route.driver.name}</Table.Cell>
						<Table.Cell class="font-mono text-muted-foreground">{route.vehiclePlate || 'N/A'}</Table.Cell>
						<Table.Cell>
							<Badge variant="secondary">
								{route._count?.orders ?? route.orders?.length ?? 0}
							</Badge>
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if route.status === 'PENDING'}
								<Badge variant="secondary">Pendiente</Badge>
							{:else if route.status === 'IN_PROGRESS'}
								<Badge variant="default" class="bg-blue-600 hover:bg-blue-700">En Reparto</Badge>
							{:else if route.status === 'COMPLETED'}
								<Badge variant="default" class="bg-green-600 hover:bg-green-700">Completado</Badge>
							{:else}
								<Badge variant="destructive">Cancelado</Badge>
							{/if}
						</Table.Cell>
						<Table.Cell class="text-right">
							<Button variant="ghost" size="sm" href="/logistica/hojas/{route.id}">
								Ver Detalle
							</Button>
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row>
						<Table.Cell colspan={6} class="h-24 text-center">
							No se encontraron hojas de ruta registradas.
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
		{#if data.total > data.limit}
			<div class="flex justify-center items-center gap-2 border-t p-3">
				{#if data.page > 1}
					<Button variant="outline" size="sm" href={pageUrl(data.page - 1)}>Anterior</Button>
				{/if}
				<span class="px-2 text-sm text-muted-foreground">
					Página {data.page} de {lastPage} · {data.total} hojas de ruta
				</span>
				{#if data.page < lastPage}
					<Button variant="outline" size="sm" href={pageUrl(data.page + 1)}>Siguiente</Button>
				{/if}
			</div>
		{/if}
	</div>
{:else}
	{#if showCreateDriver}
		<div class="border rounded-lg p-6 bg-card mb-6 max-w-md">
			<h3 class="text-lg font-bold mb-4">Nuevo Repartidor</h3>
			<form method="POST" action="?/createDriver" class="space-y-4">
				<div class="space-y-1">
					<label for="driverName" class="text-sm font-medium">Nombre Completo</label>
					<Input type="text" id="driverName" name="name" placeholder="Ej: Juan Pérez" bind:value={driverName} required />
				</div>
				<div class="space-y-1">
					<label for="driverPhone" class="text-sm font-medium">Teléfono / Contacto</label>
					<Input type="text" id="driverPhone" name="phone" placeholder="Ej: 1122334455" bind:value={driverPhone} />
				</div>
				<div class="flex space-x-2 pt-2">
					<Button type="submit">Guardar Chofer</Button>
					<Button variant="outline" type="button" onclick={() => showCreateDriver = false}>Cancelar</Button>
				</div>
			</form>
		</div>
	{/if}

	<div class="rounded-md border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Nombre</Table.Head>
					<Table.Head>Contacto</Table.Head>
					<Table.Head class="text-right">Estado</Table.Head>
					<Table.Head class="text-right">Acciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.drivers as driver}
					<Table.Row>
						<Table.Cell class="font-bold">{driver.name}</Table.Cell>
						<Table.Cell class="text-muted-foreground">{driver.phone || 'N/A'}</Table.Cell>
						<Table.Cell class="text-right">
							{#if driver.isActive}
								<Badge variant="default" class="bg-green-600 hover:bg-green-700">Activo</Badge>
							{:else}
								<Badge variant="secondary">Inactivo</Badge>
							{/if}
						</Table.Cell>
						<Table.Cell class="text-right">
							<form method="POST" action="?/updateDriverStatus" class="inline">
								<input type="hidden" name="id" value={driver.id} />
								<input type="hidden" name="isActive" value={!driver.isActive} />
								<Button type="submit" variant="ghost" size="sm">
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
