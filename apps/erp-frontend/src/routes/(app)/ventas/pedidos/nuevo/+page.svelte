<script lang="ts">
	import * as Form from "$lib/components/ui/form/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { createOrderSchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import EntityCombobox, { toClientItems, toProductItems } from "$lib/components/entity-combobox.svelte";

	import type { z } from "zod";
	
	let { data, form: pageForm } = $props();

	const clientItems = $derived(toClientItems(data.clients));
	const productItems = $derived(toProductItems(data.products));

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof createOrderSchema>>(data.form as any, {
		// @ts-expect-error Zod version mismatch
		validators: zodClient(createOrderSchema)
	});

	const { form: formData, enhance } = form;

	// Estado del carrito (Point of Sale logic)
	let cart = $state<{ product: any; quantity: number; unitPrice: number; listPrice: number }[]>([]);
	let selectedProductId = $state("");
	let selectedQuantity = $state(1);
	let selectedPrice = $state(0);
	let selectedListPrice = $state(0);
	let lastSelectedProductId = $state("");

	let cartTotal = $derived(cart.reduce((acc, item) => acc + (item.quantity * item.unitPrice), 0));

	function mayoristaPrice(prod: {
		prices?: Array<{ price: string | number; priceTier?: { name: string; isDefault: boolean } | null }>;
	} | undefined): number {
		if (!prod?.prices?.length) return 0;
		const named = prod.prices.find((p) => p.priceTier?.name === 'Mayorista');
		if (named) return Number(named.price);
		const notDefault = prod.prices.find((p) => p.priceTier && !p.priceTier.isDefault);
		if (notDefault) return Number(notDefault.price);
		return 0;
	}

	$effect(() => {
		$formData.cartJson = JSON.stringify(
			cart.map(i => ({
				productId: i.product.id,
				quantity: i.quantity,
				unitPrice: i.unitPrice
			}))
		);
	});

	$effect(() => {
		if (selectedProductId === lastSelectedProductId) return;
		lastSelectedProductId = selectedProductId;
		if (!selectedProductId) {
			selectedPrice = 0;
			selectedListPrice = 0;
			return;
		}
		const prod = data.products.find((p: { id: string }) => p.id === selectedProductId);
		const ref = mayoristaPrice(prod);
		selectedListPrice = ref;
		selectedPrice = ref;
	});

	function addToCart() {
		if (!selectedProductId || selectedQuantity <= 0) return;
		const prod = data.products.find((p: { id: string }) => p.id === selectedProductId);
		if (!prod) return;

		const existing = cart.find(i => i.product.id === prod.id);
		if (existing) {
			existing.quantity += selectedQuantity;
			existing.unitPrice = selectedPrice;
		} else {
			cart.push({
				product: prod,
				quantity: selectedQuantity,
				unitPrice: selectedPrice,
				listPrice: selectedListPrice
			});
		}

		selectedProductId = "";
		selectedQuantity = 1;
		selectedPrice = 0;
		selectedListPrice = 0;
	}

	function removeFromCart(productId: string) {
		cart = cart.filter(i => i.product.id !== productId);
	}
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/ventas/pedidos">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Nueva Venta (B2B)</h2>
		<p class="text-muted-foreground">Armado de pedido a Cuenta Corriente.</p>
	</div>
</div>

<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
	<!-- Columna Izquierda: Selección -->
	<div class="lg:col-span-2 space-y-6">
		
		<form method="POST" use:enhance id="order-form">
			{#if (pageForm as any)?.error}
				<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium mb-4">
					{(pageForm as any).error}
				</div>
			{/if}

			<input type="hidden" name="cartJson" bind:value={$formData.cartJson} />

			<div class="border rounded-md p-6 space-y-4 bg-card mb-6">
				<h3 class="font-bold text-lg border-b pb-2">1. Seleccionar Cliente</h3>
				<Form.Field {form} name="clientId">
					<Form.Control>
						{#snippet children({ props })}
							<EntityCombobox
								{...props}
								bind:value={$formData.clientId}
								items={clientItems}
								placeholder="Escribí nombre o CUIT..."
								emptyText="No se encontró el cliente."
							/>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<div class="border rounded-md p-6 space-y-4 bg-card mb-6">
				<h3 class="font-bold text-lg border-b pb-2">2. Notas del Pedido</h3>
				<Form.Field {form} name="notes">
					<Form.Control>
						{#snippet children({ props })}
							<Input {...props} bind:value={$formData.notes} placeholder="Observaciones de entrega..." />
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<div class="border rounded-md p-6 bg-card mb-6">
				<h3 class="font-bold text-lg border-b pb-2">3. Cobranza y Estado</h3>
				<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
					<Form.Field {form} name="paymentMethod">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label>Medio de Pago *</Form.Label>
								<select 
									class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
									{...props} 
									bind:value={$formData.paymentMethod}
								>
									<option value="CASH">Efectivo (Pago al Contado)</option>
									<option value="TRANSFER">Transferencia Bancaria</option>
									<option value="CARD">Tarjeta de Débito/Crédito</option>
									<option value="ACCOUNT">Cuenta Corriente (A Plazo)</option>
								</select>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>

					<Form.Field {form} name="status">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label>Estado del Pedido *</Form.Label>
								<select 
									class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
									{...props} 
									bind:value={$formData.status}
								>
									<option value="CONFIRMED">Confirmado (Listo para Despacho)</option>
									<option value="PENDING">Borrador (Pendiente)</option>
									<option value="DELIVERED">Entregado</option>
								</select>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>
				</div>
			</div>
		</form>

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<h3 class="font-bold text-lg border-b pb-2">4. Agregar Productos</h3>
			<div class="flex items-end gap-2">
				<div class="flex-1 space-y-1">
					<label for="product-select" class="text-sm font-medium">Producto</label>
					<EntityCombobox
						id="product-select"
						bind:value={selectedProductId}
						items={productItems}
						placeholder="Escribí SKU o nombre..."
						emptyText="No se encontró el producto."
					/>
				</div>
				<div class="w-24 space-y-1">
					<label for="product-qty" class="text-sm font-medium">Cant.</label>
					<Input id="product-qty" type="number" bind:value={selectedQuantity} min="1" />
				</div>
				<div class="w-36 space-y-1">
					<label for="product-price" class="text-sm font-medium">Precio mayorista ($)</label>
					<Input id="product-price" type="number" step="0.01" bind:value={selectedPrice} min="0" />
					{#if selectedProductId}
						<p class="text-[0.7rem] text-muted-foreground">
							{#if selectedListPrice > 0}
								Lista: ${selectedListPrice.toLocaleString('es-AR', { minimumFractionDigits: 2 })} — podés cambiarlo
							{:else}
								Sin precio mayorista cargado
							{/if}
						</p>
					{/if}
				</div>
				<Button onclick={addToCart} disabled={!selectedProductId}>
					<PlusIcon class="h-4 w-4 mr-2" /> Agregar
				</Button>
			</div>
		</div>

	</div>

	<!-- Columna Derecha: Carrito -->
	<div class="border rounded-md bg-card flex flex-col h-fit sticky top-6">
		<div class="p-4 border-b bg-muted/50 rounded-t-md">
			<h3 class="font-bold text-lg">Resumen del Pedido</h3>
		</div>
		
		<div class="p-0 overflow-y-auto max-h-[400px]">
			<Table.Root>
				<Table.Body>
					{#each cart as item}
						<Table.Row>
							<Table.Cell class="py-3">
								<div class="font-medium text-sm">{item.product.name}</div>
								<div class="text-xs text-muted-foreground">
									{item.quantity} x ${item.unitPrice.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
									{#if item.listPrice > 0 && Math.abs(item.unitPrice - item.listPrice) > 0.009}
										<span class="text-amber-700"> (lista ${item.listPrice.toLocaleString('es-AR', { minimumFractionDigits: 2 })})</span>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell class="text-right font-bold py-3">
								${(item.quantity * item.unitPrice).toLocaleString('es-AR')}
							</Table.Cell>
							<Table.Cell class="w-10 py-3">
								<Button variant="ghost" size="icon" class="h-8 w-8 text-destructive" onclick={() => removeFromCart(item.product.id)}>
									<TrashIcon class="h-4 w-4" />
								</Button>
							</Table.Cell>
						</Table.Row>
					{:else}
						<Table.Row>
							<Table.Cell colspan={3} class="h-32 text-center text-muted-foreground">
								El carrito está vacío
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>

		<div class="p-6 border-t mt-auto">
			<div class="flex items-center justify-between mb-4">
				<span class="text-lg font-bold">Total a Facturar</span>
				<span class="text-2xl font-black text-primary">${cartTotal.toLocaleString('es-AR')}</span>
			</div>
			
			<!-- Relacionamos este botón con el form mediante el atributo form -->
			<Button type="submit" form="order-form" class="w-full text-lg h-12" disabled={cart.length === 0}>
				{#if $formData.paymentMethod === 'ACCOUNT'}
					Confirmar Pedido (Cta. Cte)
				{:else}
					Registrar Venta (Pago Contado)
				{/if}
			</Button>
			<p class="text-xs text-center text-muted-foreground mt-2">
				{#if $formData.paymentMethod === 'ACCOUNT'}
					El monto se imputará a la cuenta del cliente.
				{:else}
					El pedido se registrará como pago al contado ({$formData.paymentMethod === 'CASH' ? 'Efectivo' : $formData.paymentMethod === 'TRANSFER' ? 'Transferencia' : 'Tarjeta'}).
				{/if}
			</p>
		</div>
	</div>
</div>
