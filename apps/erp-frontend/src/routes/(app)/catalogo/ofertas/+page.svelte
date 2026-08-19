<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";

	let { data } = $props();

	function formatMoney(value: number): string {
		return '$' + Number(value).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	function translateType(type: string): string {
		return type === 'QTY_BREAK' ? 'Cantidad' : 'Combo';
	}
</script>

<div class="flex items-center justify-between space-y-2 mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Ofertas</h2>
		<p class="text-muted-foreground">Descuentos por cantidad (varias escalas) y combos aplicables en caja.</p>
	</div>
	<Button href="/catalogo/ofertas/nueva">
		<PlusIcon class="mr-2 h-4 w-4" />
		Nueva Oferta
	</Button>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Nombre</Table.Head>
				<Table.Head>Tipo</Table.Head>
				<Table.Head>Productos</Table.Head>
				<Table.Head class="text-right">Precio Total</Table.Head>
				<Table.Head>Estado</Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.offers as offer}
				<Table.Row>
					<Table.Cell class="font-medium">{offer.name}</Table.Cell>
					<Table.Cell>{translateType(offer.type)}</Table.Cell>
					<Table.Cell class="text-sm text-muted-foreground">
						{offer.items.map((i: any) => `${i.product.name} x${i.quantity}`).join(', ')}
					</Table.Cell>
					<Table.Cell class="text-right font-medium">{formatMoney(Number(offer.totalPrice))}</Table.Cell>
					<Table.Cell>
						{#if offer.isActive}
							<Badge variant="default" class="bg-green-600 hover:bg-green-700">Activa</Badge>
						{:else}
							<Badge variant="secondary">Inactiva</Badge>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right">
						<form method="POST" action="?/toggleActive" class="inline">
							<input type="hidden" name="id" value={offer.id} />
							<input type="hidden" name="isActive" value={offer.isActive} />
							<Button variant="ghost" size="sm" type="submit">
								{offer.isActive ? 'Desactivar' : 'Activar'}
							</Button>
						</form>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={6} class="h-24 text-center">
						No hay ofertas creadas.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
