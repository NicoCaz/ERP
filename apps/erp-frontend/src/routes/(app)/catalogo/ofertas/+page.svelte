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

	function resolveProductPrice(product: any): number {
		if (!product) return 0;
		if (Array.isArray(product.prices) && product.prices.length > 0) {
			const def = product.prices.find((p: any) => p.priceTier?.isDefault);
			return Number(def?.price ?? product.prices[0]?.price ?? 0);
		}
		return Number(product.price || 0);
	}

	function getOfferEffectivePrice(offer: any): number {
		if (offer.discountType === 'PAY_X_GET_Y' && offer.payQuantity) {
			const item = offer.items?.[0];
			const prodPrice = resolveProductPrice(item?.product);
			return Math.round(Number(offer.payQuantity) * prodPrice * 100) / 100;
		}
		if (offer.discountType === 'PERCENTAGE' && offer.discountPercent) {
			const listTotal = (offer.items ?? []).reduce(
				(sum: number, i: any) => sum + resolveProductPrice(i.product) * i.quantity,
				0
			);
			return Math.round(listTotal * (1 - Number(offer.discountPercent) / 100) * 100) / 100;
		}
		return Number(offer.totalPrice || 0);
	}
</script>

<div class="flex items-center justify-between space-y-2 mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Ofertas y Combos</h2>
		<p class="text-muted-foreground">Promociones estilo 3x2 atadas a lista, combos y escalas de cantidad aplicables en caja.</p>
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
				<Table.Head>Modalidad</Table.Head>
				<Table.Head>Productos</Table.Head>
				<Table.Head class="text-right">Precio Actual</Table.Head>
				<Table.Head>Estado</Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.offers as offer}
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
								{translateType(offer.type)} Fijo
							</Badge>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-sm text-muted-foreground">
						{offer.items.map((i: any) => `${i.product?.name ?? 'Producto'} x${i.quantity}`).join(', ')}
					</Table.Cell>
					<Table.Cell class="text-right font-medium">
						<div>
							<span class="font-bold text-base {offer.discountType === 'PAY_X_GET_Y' ? 'text-amber-900' : offer.discountType === 'PERCENTAGE' ? 'text-violet-900' : ''}">
								{formatMoney(getOfferEffectivePrice(offer))}
							</span>
							{#if offer.discountType === 'PAY_X_GET_Y'}
								<p class="text-[11px] text-muted-foreground">
									Atado a lista (${formatMoney(resolveProductPrice(offer.items?.[0]?.product))} c/u)
								</p>
							{:else if offer.discountType === 'PERCENTAGE'}
								<p class="text-[11px] text-muted-foreground">
									Atado a lista ({offer.discountPercent}% desc.)
								</p>
							{:else}
								<p class="text-[11px] text-muted-foreground">Precio fijo</p>
							{/if}
						</div>
					</Table.Cell>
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
