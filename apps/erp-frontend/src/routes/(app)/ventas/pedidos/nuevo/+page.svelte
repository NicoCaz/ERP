<script lang="ts">
	import { enhance } from "$app/forms";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import TruckIcon from "@lucide/svelte/icons/truck";
	import EntityCombobox, { toClientItems, toProductItems } from "$lib/components/entity-combobox.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import FieldError, { invalid } from "$lib/components/field-error.svelte";
	import { formatMoney } from "$lib/format-price";
	import { invoiceMode } from "$lib/pos-invoicing";

	let { data, form } = $props();

	const clientItems = $derived(toClientItems(data.clients));
	const productItems = $derived(toProductItems(data.products));

	let paymentMethod = $state("CASH");
	// La UI solo informa: el servidor aplica la regla igual (pos-invoicing).
	const invoice = $derived(invoiceMode([{ method: paymentMethod, amount: 1 }]));

	// Estado del carrito (Point of Sale logic)
	let cart = $state<{ product: any; quantity: number; unitPrice: number; listPrice: number }[]>([]);
	let selectedProductId = $state("");
	let selectedQuantity = $state(1);
	let selectedPrice = $state(0);
	let selectedListPrice = $state(0);
	let lastSelectedProductId = $state("");

	// Recargo por reparto a domicilio: se aplica a todos los ítems, incluso los que se agreguen después.
	let surchargeOn = $state(false);
	let surchargeInput = $state(5);
	const surchargePct = $derived(surchargeOn ? Math.min(10, Math.max(5, Number(surchargeInput) || 5)) : 0);
	const charged = (price: number) => (surchargePct ? Math.round(price * (100 + surchargePct)) / 100 : price);

	let cartTotal = $derived(cart.reduce((acc, item) => acc + (item.quantity * charged(item.unitPrice)), 0));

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

	const cartJson = $derived(
		JSON.stringify(cart.map((i) => ({ productId: i.product.id, quantity: i.quantity, unitPrice: charged(i.unitPrice) })))
	);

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

<PageHeader title="Nueva Venta (B2B)" description="Armado de pedido a Cuenta Corriente." back="/ventas/pedidos" />

<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
	<!-- Columna Izquierda: Selección -->
	<div class="lg:col-span-2 space-y-6">
		
		<form method="POST" use:enhance id="order-form">
			{#if form?.error}
				<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium mb-4">
					{form.error}
				</div>
			{/if}
			<FieldError errors={form?.errors} name="cartJson" />

			<input type="hidden" name="cartJson" value={cartJson} />

			<div class="border rounded-md p-6 space-y-4 bg-card mb-6">
				<h3 class="font-bold text-lg border-b pb-2">
					<label for="clientId">1. Seleccionar Cliente</label>
				</h3>
				<div class="space-y-2">
					<EntityCombobox
						id="clientId"
						name="clientId"
						value={form?.values?.clientId ?? ""}
						items={clientItems}
						placeholder="Escribí nombre o CUIT..."
						emptyText="No se encontró el cliente."
						required
						{...invalid(form?.errors, "clientId")}
					/>
					<FieldError errors={form?.errors} name="clientId" />
				</div>
			</div>

			<div class="border rounded-md p-6 space-y-4 bg-card mb-6">
				<h3 class="font-bold text-lg border-b pb-2">
					<label for="notes">2. Notas del Pedido</label>
				</h3>
				<div class="space-y-2">
					<Input id="notes" name="notes" value={form?.values?.notes ?? ""} placeholder="Observaciones de entrega..." {...invalid(form?.errors, "notes")} />
					<FieldError errors={form?.errors} name="notes" />
				</div>
			</div>

			<div class="border rounded-md p-6 bg-card mb-6">
				<h3 class="font-bold text-lg border-b pb-2">3. Cobranza y Estado</h3>
				<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
					<div class="space-y-2">
						<Label for="paymentMethod">Medio de Pago *</Label>
						<select
							id="paymentMethod"
							name="paymentMethod"
							class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
							bind:value={paymentMethod}
							{...invalid(form?.errors, "paymentMethod")}
						>
							<option value="CASH">Efectivo (Pago al Contado)</option>
							<option value="TRANSFER">Transferencia Bancaria</option>
							<option value="CARD">Tarjeta de Débito/Crédito</option>
							<option value="QR">QR</option>
							<option value="ACCOUNT">Cuenta Corriente (A Plazo)</option>
						</select>
						<FieldError errors={form?.errors} name="paymentMethod" />
						{#if invoice === 'optional'}
							<label class="flex items-center gap-2 pt-1 text-sm">
								<input type="checkbox" name="emitInvoice" class="h-4 w-4 rounded border-input" checked={form?.values?.emitInvoice === 'on'} />
								Emitir Factura C
							</label>
						{:else if invoice === 'always'}
							<p class="pt-1 text-sm text-muted-foreground">Tarjeta y QR se facturan siempre (Factura C).</p>
						{:else}
							<p class="pt-1 text-sm text-muted-foreground">Transferencia y cuenta corriente no se facturan.</p>
						{/if}
					</div>

					<div class="space-y-2">
						<Label for="status">Estado del Pedido *</Label>
						<select
							id="status"
							name="status"
							class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
							value={form?.values?.status ?? "CONFIRMED"}
							{...invalid(form?.errors, "status")}
						>
							<option value="CONFIRMED">Confirmado (Listo para Despacho)</option>
							<option value="PENDING">Borrador (Pendiente)</option>
							<option value="DELIVERED">Entregado</option>
						</select>
						<FieldError errors={form?.errors} name="status" />
					</div>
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
								Lista: {formatMoney(selectedListPrice)} — podés cambiarlo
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
									{item.quantity} x {formatMoney(charged(item.unitPrice))}
									{#if item.listPrice > 0 && Math.abs(item.unitPrice - item.listPrice) > 0.009}
										<span class="text-amber-700"> (lista {formatMoney(item.listPrice)})</span>
									{/if}
									{#if surchargePct}
										<span class="text-blue-700"> (+{surchargePct}% reparto)</span>
									{/if}
								</div>
							</Table.Cell>
							<Table.Cell class="text-right font-bold py-3">
								{formatMoney(item.quantity * charged(item.unitPrice))}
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
			<div class="mb-4 flex items-center gap-2">
				<Button type="button" variant={surchargeOn ? "default" : "outline"} size="sm" aria-pressed={surchargeOn} onclick={() => (surchargeOn = !surchargeOn)}>
					<TruckIcon class="h-4 w-4 mr-2" /> {surchargeOn ? "Quitar recargo reparto" : "Recargo reparto"}
				</Button>
				{#if surchargeOn}
					<Input type="number" min="5" max="10" step="0.5" bind:value={surchargeInput} class="w-20 h-9" aria-label="Porcentaje de recargo (5 a 10)" />
					<span class="text-sm text-muted-foreground">%</span>
				{/if}
			</div>
			<div class="flex items-center justify-between mb-4">
				<span class="text-lg font-bold">Total a Facturar</span>
				<span class="text-2xl font-black text-primary">{formatMoney(cartTotal)}</span>
			</div>
			
			<!-- Relacionamos este botón con el form mediante el atributo form -->
			<Button type="submit" form="order-form" class="w-full text-lg h-12" disabled={cart.length === 0}>
				{#if paymentMethod === 'ACCOUNT'}
					Confirmar Pedido (Cta. Cte)
				{:else}
					Registrar Venta (Pago Contado)
				{/if}
			</Button>
			<p class="text-xs text-center text-muted-foreground mt-2">
				{#if paymentMethod === 'ACCOUNT'}
					El monto se imputará a la cuenta del cliente.
				{:else}
					El pedido se registrará como pago al contado ({paymentMethod === 'CASH' ? 'Efectivo' : paymentMethod === 'TRANSFER' ? 'Transferencia' : 'Tarjeta'}).
				{/if}
			</p>
		</div>
	</div>
</div>
