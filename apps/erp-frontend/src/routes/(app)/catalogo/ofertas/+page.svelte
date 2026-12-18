<script lang="ts">
	import ConfirmDialog, { FormConfirmation } from "$lib/components/confirm-dialog.svelte";
	import { enhance } from "$app/forms";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import PencilIcon from "@lucide/svelte/icons/pencil";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import SearchIcon from "@lucide/svelte/icons/search";
	import PageHeader from "$lib/components/page-header.svelte";
	import ActiveBadge from "$lib/components/active-badge.svelte";
	import { formatMoney } from "$lib/format-price";
	import { offerUnitTargetPrice } from "$lib/pos-offers";
	import { listPrice } from "./list-price";
	import type { PageData } from "./$types";

	let { data } = $props();

	type Offer = PageData["offers"][number];

	// El mismo cálculo que hace la caja, con el precio de lista actual de cada producto.
	const effectivePrice = (offer: Offer) =>
		offerUnitTargetPrice(offer, (id) => listPrice(offer.items.find((i) => i.productId === id)?.product));

	// Keep the search across edit round-trips (edit page redirects back here).
	const SEARCH_KEY = "ofertas-search";
	let search = $state(typeof sessionStorage === "undefined" ? "" : (sessionStorage.getItem(SEARCH_KEY) ?? ""));
	$effect(() => sessionStorage.setItem(SEARCH_KEY, search));

	const sortedOffers = $derived(
		[...data.offers].sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }))
	);

	const filteredOffers = $derived.by(() => {
		const q = search.trim().toLowerCase();
		if (!q) return sortedOffers;
		return sortedOffers.filter(
			(offer) =>
				offer.name.toLowerCase().includes(q) ||
				offer.items.some((item) => item.product?.name?.toLowerCase().includes(q))
		);
	});

	const confirmation = new FormConfirmation();
</script>

<PageHeader
	title="Ofertas y Combos"
	description="Promociones estilo 3x2 atadas a lista, combos y escalas de cantidad aplicables en caja."
	class="mb-4"
>
	<Button href="/catalogo/ofertas/nueva">
		<PlusIcon class="mr-2 h-4 w-4" />
		Nueva Oferta
	</Button>
</PageHeader>

<div class="flex items-center gap-2 mb-4">
	<div class="relative flex-1 max-w-sm">
		<SearchIcon class="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
		<Input
			type="search"
			placeholder="Buscar por nombre o producto..."
			bind:value={search}
			class="pl-8"
		/>
	</div>
	{#if search}
		<Button variant="ghost" size="sm" onclick={() => (search = "")}>Limpiar</Button>
	{/if}
	<span class="ml-auto text-sm text-muted-foreground">
		{filteredOffers.length} {filteredOffers.length === 1 ? "oferta" : "ofertas"}
	</span>
</div>

<div class="rounded-md border bg-card">
	<Table.Root class="tabular-nums">
		<Table.Header>
			<Table.Row>
				<Table.Head>Nombre</Table.Head>
				<Table.Head>Modalidad</Table.Head>
				<Table.Head>Productos</Table.Head>
				<Table.Head class="text-right">Precio Actual</Table.Head>
				<Table.Head>Estado</Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each filteredOffers as offer (offer.id)}
				<Table.Row>
					<Table.Cell class="font-medium">{offer.name}</Table.Cell>
					<Table.Cell>
						{#if offer.discountType === 'PAY_X_GET_Y'}
							<Badge variant="outline" class="border-amber-300 bg-amber-50 text-amber-900 font-semibold">
								Llevá {offer.items?.[0]?.quantity ?? '?'} Pagá {offer.payQuantity}
							</Badge>
						{:else if offer.discountType === 'PERCENTAGE'}
							<Badge variant="outline" class="border-violet-300 bg-violet-50 text-violet-900 font-semibold">
								Combo {offer.discountPercent}% OFF
							</Badge>
						{:else}
							<Badge variant="secondary">
								{offer.type === 'QTY_BREAK' ? 'Volumen' : 'Combo'} Fijo
							</Badge>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-sm text-muted-foreground">
						{offer.items.map((i) => `${i.product?.name ?? 'Producto'} x${i.quantity}`).join(', ')}
					</Table.Cell>
					<Table.Cell class="text-right font-medium">
						<div>
							<span class="font-bold text-base {offer.discountType === 'PAY_X_GET_Y' ? 'text-amber-900' : offer.discountType === 'PERCENTAGE' ? 'text-violet-900' : ''}">
								{formatMoney(effectivePrice(offer))}
							</span>
							{#if offer.discountType === 'PAY_X_GET_Y'}
								<p class="text-[11px] text-muted-foreground">
									Atado a lista ({formatMoney(listPrice(offer.items[0]?.product))} c/u)
								</p>
							{:else if offer.discountType === 'PERCENTAGE'}
								<p class="text-[11px] text-muted-foreground">
									Atado a lista ({offer.discountPercent}% desc.)
								</p>
							{:else}
								{#if offer.type === 'QTY_BREAK' && offer.items?.[0]?.quantity}
								<p class="text-[11px] text-muted-foreground">{formatMoney(effectivePrice(offer) / offer.items[0].quantity)} c/u (desde {offer.items[0].quantity}u)</p>
							{:else}
								<p class="text-[11px] text-muted-foreground">Precio fijo</p>
							{/if}
							{/if}
						</div>
					</Table.Cell>
					<Table.Cell>
						<ActiveBadge active={offer.isActive} labels={['Activa', 'Inactiva']} />
					</Table.Cell>
					<Table.Cell class="text-right">
						<div class="flex items-center justify-end gap-1">
							<Button variant="ghost" size="sm" href={`/catalogo/ofertas/${offer.id}`} aria-label="Editar oferta" title="Editar oferta">
								<PencilIcon class="h-3.5 w-3.5 mr-1 text-muted-foreground" />
								Editar
							</Button>
							<form method="POST" action="?/toggleActive" use:enhance={confirmation.submit('')} class="inline">
								<input type="hidden" name="id" value={offer.id} />
								<input type="hidden" name="isActive" value={offer.isActive} />
								<Button variant="ghost" size="sm" type="submit" disabled={confirmation.submitting}>
									{offer.isActive ? "Desactivar" : "Activar"}
								</Button>
							</form>
							<form
								method="POST"
								action="?/delete" use:enhance={confirmation.submit(() => `¿Eliminar la oferta “${offer.name}” definitivamente?`)}
								class="ml-3 inline border-l pl-3"
							>
								<input type="hidden" name="id" value={offer.id} />
								<Button variant="ghost" size="sm" type="submit" disabled={confirmation.submitting} class="text-destructive hover:text-destructive" aria-label="Eliminar oferta" title="Eliminar oferta">
									<TrashIcon class="h-3.5 w-3.5" />
								</Button>
							</form>
						</div>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={6} class="h-24 text-center">
						{search ? "No se encontraron ofertas que coincidan con la búsqueda." : "No hay ofertas creadas."}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

<ConfirmDialog
	open={!!confirmation.description}
	title="Confirmar acción"
	description={confirmation.description}
	onconfirm={() => confirmation.answer(true)}
	oncancel={() => confirmation.answer(false)}
/>
