<script lang="ts">
	import type { PageProps } from "./$types";
	import { enhance } from "$app/forms";
	import { SubmitKey } from "$lib/submit-key";
	import { onMount, tick, untrack } from "svelte";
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
	import { CONSUMIDOR_FINAL_CUIT } from "$lib/pos-debt";
	import { agreedPrice, priceOrderCart, surcharge, type OrderCartItem } from "$lib/order-cart";
	import ItemListTools from "$lib/components/item-list-tools.svelte";
	import { viewItems, type ItemSort } from "$lib/table-sort";

	let { data, form, quoteOnly = false }: {
		data: Pick<PageProps["data"], "clients" | "products" | "offers" | "quote" | "user">;
		form: PageProps["form"];
		quoteOnly?: boolean;
	} = $props();

	const clientItems = $derived(toClientItems(data.clients));
	const productItems = $derived(toProductItems(data.products));

	let paymentMethod = $state<string>(untrack(() => (data.quote ? (data.quote.paymentMethod ?? "") : "CASH")));
	// La UI solo informa: el servidor aplica la regla igual (pos-invoicing).
	const invoice = $derived(invoiceMode([{ method: paymentMethod, amount: 1 }]));

	// Estado del carrito (Point of Sale logic)
	let cart = $state<{ product: any; quantity: number; unitPrice: number; listPrice: number; noPromo?: boolean; agreed?: OrderCartItem['agreed'] }[]>([]);
	let selectedProductId = $state("");
	let itemQuery = $state("");
	let itemSort = $state<ItemSort>("added");
	let itemDir = $state<"asc" | "desc">("asc");
	let selectedQuantity = $state(1);
	let selectedPrice = $state(0);
	let selectedListPrice = $state(0);
	let lastSelectedProductId = $state("");
	// Sticky per order: some clients (pay days later) never get promos.
	let selectedNoPromo = $state(false);

	// Recargo por reparto a domicilio: se aplica a todos los ítems, incluso los que se agreguen después.
	const quoteSurcharge = $derived(data.quote?.surchargePct ?? 0);
	let surchargeOn = $state(untrack(() => quoteSurcharge > 0));
	let surchargeInput = $state(untrack(() => quoteSurcharge || 5));
	const surchargePct = $derived(surchargeOn ? Math.min(10, Math.max(5, Number(surchargeInput) || 5)) : 0);

	// Same offer engine as the POS: wholesale promos (e.g. "2 cajones") apply automatically.
	const priced = $derived(
		priceOrderCart(
			cart.map((i) => ({ productId: i.product.id, name: i.product.name, quantity: i.quantity, unitPrice: i.unitPrice, noPromo: i.noPromo, agreed: i.agreed })),
			data.offers,
			paymentMethod,
			surcharge(surchargePct),
			surcharge(surchargePct, quoteSurcharge)
		)
	);
	let cartTotal = $derived(priced.total);

	// Same fallback as createOrder: wholesale price when loaded, else the retail (default) price.
	function mayoristaPrice(prod: {
		prices?: Array<{ price: string | number; priceTier?: { name: string; isDefault: boolean } | null }>;
	} | undefined): number {
		if (!prod?.prices?.length) return 0;
		const named = Number(prod.prices.find((p) => p.priceTier?.name === 'Mayorista')?.price);
		if (named > 0) return named;
		const notDefault = Number(prod.prices.find((p) => p.priceTier && !p.priceTier.isDefault)?.price);
		if (notDefault > 0) return notDefault;
		const retail = Number(prod.prices.find((p) => p.priceTier?.isDefault)?.price);
		return retail > 0 ? retail : 0;
	}

	const cartJson = $derived(JSON.stringify(priced.lines));

	// Draft survives leaving the page (e.g. to check promos) until the sale is registered.
	const DRAFT_KEY = untrack(() => quoteOnly ? `erp:caja-quote:${data.user?.id}` : "erp:order-draft");
	// Initial values only: after mount the draft/quote logic owns these fields.
	let clientId = $state(untrack(() => form?.values?.clientId ?? ""));
	let quoteName = $state(untrack(() => form?.values?.quoteName ?? data.quote?.quoteName ?? ""));
	let occasional = $state(untrack(() => form?.values ? "quoteName" in form.values : !!quoteName));
	const finalConsumer = $derived(occasional || data.clients.some(c => c.id === clientId && c.cuit === CONSUMIDOR_FINAL_CUIT));
	const needsAccount = $derived(finalConsumer && paymentMethod === "ACCOUNT");
	let status = $state(untrack(() => quoteOnly ? "QUOTE" : form?.values?.status ?? (data.quote && !data.quote.edit ? "CONFIRMED" : "QUOTE")));
	let notes = $state(untrack(() => form?.values?.notes ?? ""));
	let draftReady = $state(false);
	// One save at a time: a double click used to create the order twice.
	let submitting = $state(false);
	const submitKey = new SubmitKey();
	// Quote lines whose product is no longer sold: shown so they are not lost silently.
	let droppedQuoteItems = $state(0);

	onMount(() => {
		if (data.quote && !form) {
			clientId = data.quote.clientId;
			notes = data.quote.notes;
			const quoted = new Map<string, NonNullable<OrderCartItem['agreed']>>();
			for (const { productId, quantity, unitPrice } of data.quote.items)
				quoted.set(productId, [...(quoted.get(productId) ?? []), { quantity, unitPrice }]);
			cart = [...quoted].flatMap(([productId, agreed]) => {
				const product = data.products.find((p: { id: string }) => p.id === productId);
				const price = mayoristaPrice(product);
				return product ? [{ product, quantity: agreed.reduce((sum, l) => sum + l.quantity, 0), unitPrice: price, listPrice: price, agreed }] : [];
			});
			droppedQuoteItems = quoted.size - cart.length;
			draftReady = true;
			return;
		}
		try {
			const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
			if (d && !form) {
				clientId = d.clientId ?? "";
				quoteName = d.quoteName ?? "";
				occasional = !!d.occasional;
				paymentMethod = d.paymentMethod ?? "CASH";
				// Drafts from before quotes may carry PENDING, which the form no longer offers.
				status = !quoteOnly && ["QUOTE", "CONFIRMED", "DELIVERED"].includes(d.status) ? d.status : "QUOTE";
				notes = d.notes ?? "";
				surchargeOn = !!d.surchargeOn;
				surchargeInput = d.surchargeInput ?? 5;
				cart = (d.cart ?? []).flatMap((i: { productId: string; quantity: number; unitPrice: number; listPrice: number; noPromo?: boolean }) => {
					const product = data.products.find((p: { id: string }) => p.id === i.productId);
					return product ? [{ product, quantity: i.quantity, unitPrice: i.unitPrice, listPrice: i.listPrice, noPromo: i.noPromo }] : [];
				});
			}
		} catch {
			localStorage.removeItem(DRAFT_KEY);
		}
		draftReady = true;
	});

	$effect(() => {
		const draft = {
			clientId, occasional, quoteName, paymentMethod, status, notes, surchargeOn, surchargeInput,
			cart: cart.map((i) => ({ productId: i.product.id, quantity: i.quantity, unitPrice: i.unitPrice, listPrice: i.listPrice, noPromo: i.noPromo }))
		};
		// A quote being confirmed is not a local draft: leaving keeps the quote as it was.
		if (!draftReady || data.quote) return;
		if (draft.cart.length || draft.clientId || draft.quoteName || draft.notes) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
		else localStorage.removeItem(DRAFT_KEY);
	});

	// Two-step "Vaciar": the first click asks, the second one clears.
	let confirmingClear = $state(false);
	function clearDraft() {
		confirmingClear = false;
		cart = [];
		clientId = "";
		quoteName = "";
		occasional = false;
		notes = "";
		surchargeOn = false;
		selectedNoPromo = false;
		localStorage.removeItem(DRAFT_KEY);
	}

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
		// Adding more of a quoted product starts from its agreed price, not from the list.
		const agreed = untrack(() => cart.find((i) => i.product.id === selectedProductId)?.agreed);
		selectedListPrice = ref;
		selectedPrice = agreed ? agreedPrice(agreed) : ref;
		tick().then(() => (document.getElementById("product-qty") as HTMLInputElement | null)?.focus());
	});

	function addToCart() {
		if (!selectedProductId || selectedQuantity <= 0 || !(selectedPrice > 0)) return;
		const prod = data.products.find((p: { id: string }) => p.id === selectedProductId);
		if (!prod) return;

		const existing = cart.find(i => i.product.id === prod.id);
		if (existing) {
			existing.quantity += selectedQuantity;
			if (!existing.agreed || selectedPrice !== agreedPrice(existing.agreed)) {
				existing.agreed = undefined;
				existing.unitPrice = selectedPrice;
				existing.noPromo = selectedNoPromo;
			}
		} else {
			cart.push({
				product: prod,
				quantity: selectedQuantity,
				unitPrice: selectedPrice,
				listPrice: selectedListPrice,
				noPromo: selectedNoPromo
			});
		}

		selectedProductId = "";
		selectedQuantity = 1;
		selectedPrice = 0;
		selectedListPrice = 0;
		// The combobox remounts its input after a reset; wait for that before refocusing.
		setTimeout(() => document.getElementById("product-select")?.focus());
	}

	function addOnEnter(e: KeyboardEvent) {
		if (e.key !== "Enter") return;
		e.preventDefault();
		addToCart();
	}

	const paymentLabels: Record<string, string> = {
		CASH: "Efectivo",
		TRANSFER: "Transferencia",
		CARD: "Tarjeta",
		QR: "QR"
	};

	function removeFromCart(productId: string) {
		cart = cart.filter(i => i.product.id !== productId);
	}
</script>

{#if !quoteOnly}
	<PageHeader
		title={data.quote ? `${data.quote.edit ? "Editar" : "Confirmar"} presupuesto #${data.quote.orderNumber}` : "Nueva venta"}
		description="Cargá cliente, productos y cobro."
		back={data.quote ? `/ventas/pedidos/${data.quote.id}` : "/ventas/pedidos"}
	/>
{/if}

<div class="grid grid-cols-1 gap-4 lg:grid-cols-3">
	<div class="space-y-3 lg:col-span-2">
		<form
			method="POST"
			id="order-form"
			use:enhance={({ cancel, formData }) => {
				if (submitting) return cancel();
				submitKey.attach(formData);
				submitting = true;
				return async ({ result, update }) => {
					submitKey.settle(result);
					const saved = quoteOnly ? result.type === "success" : result.type === "redirect";
					if (saved && !data.quote) localStorage.removeItem(DRAFT_KEY);
					// Caja replaces the form on success. Resetting it first would persist the old cart again.
					await update({ reset: !quoteOnly, invalidateAll: !quoteOnly });
					submitting = false;
				};
			}} class="space-y-2 rounded-md border bg-card p-3">
			{#if form?.error}
				<div class="rounded-md border border-destructive/20 bg-destructive/10 p-2 text-sm font-medium text-destructive">
					{form.error}
				</div>
			{/if}
			<FieldError errors={form?.errors} name="cartJson" />

			<input type="hidden" name="cartJson" value={cartJson} />
			<input type="hidden" name="surchargePct" value={surchargePct} />
			<input type="hidden" name="quoteId" value={data.quote?.id ?? ""} />
			{#if data.quote}
				<p class="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
					{data.quote.edit ? 'Editando un presupuesto: agregá o sacá productos y guardá; no se cobra nada.' : 'Confirmando un presupuesto: sacá lo que falte y guardá.'}
					Se mantienen los precios que le pasaste al cliente; las promos de hoy no los cambian.
					{#if !data.quote.paymentMethod}
						<strong class="block">Es un presupuesto viejo: elegí abajo la forma de pago. Si los precios ya incluían el reparto, no marques el recargo.</strong>
					{/if}
					{#if droppedQuoteItems > 0}
						<strong class="block">{droppedQuoteItems === 1 ? '1 producto del presupuesto ya no está en el catálogo y no se cargó.' : `${droppedQuoteItems} productos del presupuesto ya no están en el catálogo y no se cargaron.`}</strong>
					{/if}
				</p>
			{/if}

			<fieldset class="flex flex-wrap gap-x-5 gap-y-1 text-sm">
				<legend class="sr-only">Tipo de cliente</legend>
				<label class="flex items-center gap-1.5">
					<input type="radio" name="clientType" bind:group={occasional} value={false} /> Cliente registrado
				</label>
				<label class="flex items-center gap-1.5">
					<input type="radio" name="clientType" bind:group={occasional} value={true} /> Cliente ocasional
				</label>
			</fieldset>

			<div class="grid grid-cols-12 items-start gap-2">
				<div class="col-span-12 space-y-1 md:col-span-5">
					{#if occasional}
						<Label for="quoteName" class="text-xs">Nombre de referencia *</Label>
						<Input id="quoteName" name="quoteName" bind:value={quoteName} required maxlength={120}
							placeholder="Ej.: Juan del kiosco" class="h-8" {...invalid(form?.errors, "quoteName")} />
						<FieldError errors={form?.errors} name="quoteName" />
						<p class="text-xs text-muted-foreground">Venta como Consumidor Final. Si hay reparto, anotá la dirección y el teléfono en las notas del pedido.</p>
					{:else}
						<Label for="clientId" class="text-xs">Cliente *</Label>
						{#key draftReady}
							<EntityCombobox
								id="clientId"
								name="clientId"
								bind:value={clientId}
								items={clientItems}
								placeholder="Nombre o CUIT..."
								emptyText="No se encontró el cliente."
								required
								{...invalid(form?.errors, "clientId")}
							/>
						{/key}
						<FieldError errors={form?.errors} name="clientId" />
					{/if}
				</div>

				<div class="col-span-6 space-y-1 md:col-span-3">
					<Label for="paymentMethod" class="text-xs">{quoteOnly ? "Pago previsto" : "Medio de pago"} *</Label>
					<select
						id="paymentMethod"
						name="paymentMethod"
						class="flex h-8 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
						bind:value={paymentMethod}
						required
						{...invalid(form?.errors, "paymentMethod")}
					>
						{#if data.quote && !data.quote.paymentMethod}<option value="" disabled>Elegí...</option>{/if}
						<option value="CASH">Efectivo</option>
						<option value="TRANSFER">Transferencia</option>
						<option value="CARD">Tarjeta débito/crédito</option>
						<option value="QR">QR</option>
						<option value="ACCOUNT" disabled={finalConsumer}>Cuenta corriente</option>
					</select>
					<FieldError errors={form?.errors} name="paymentMethod" />
					{#if finalConsumer}
						<p class="text-xs" class:text-destructive={needsAccount}>Cuenta corriente requiere un cliente registrado.</p>
					{/if}
				</div>

				{#if !quoteOnly}
					<div class="col-span-6 space-y-1 md:col-span-2">
						<Label for="status" class="text-xs">Estado *</Label>
						<select
							id="status"
							name="status"
							class="flex h-8 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
							bind:value={status}
							{...invalid(form?.errors, "status")}
						>
							<option value="QUOTE">Presupuesto</option>
							<option value="CONFIRMED">Confirmado</option>
							<option value="DELIVERED">Entregado</option>
						</select>
						<FieldError errors={form?.errors} name="status" />
					</div>

					<div class="col-span-12 pt-5 text-xs md:col-span-2">
						{#if !paymentMethod}
							<span class="text-muted-foreground">Falta la forma de pago</span>
						{:else if invoice === 'optional'}
							<label class="flex items-center gap-2 text-sm">
								<input type="checkbox" name="emitInvoice" class="h-4 w-4 rounded border-input" checked={form?.values?.emitInvoice === 'on'} />
								Factura C
							</label>
						{:else if invoice === 'always'}
							<span class="text-muted-foreground">Se factura (C)</span>
						{:else}
							<span class="text-muted-foreground">No se factura</span>
						{/if}
					</div>
				{/if}
			</div>

			<div class="space-y-1">
				<Input
					id="notes"
					name="notes"
					class="h-8"
					bind:value={notes}
					placeholder="Notas de entrega (opcional)"
					aria-label="Notas del pedido"
					onkeydown={(e) => e.key === "Enter" && e.preventDefault()}
					{...invalid(form?.errors, "notes")}
				/>
				<FieldError errors={form?.errors} name="notes" />
			</div>
		</form>

		<!-- Outside the form on purpose: Enter here adds a line instead of submitting the order. -->
		<div class="flex flex-wrap items-end gap-2 rounded-md border bg-card p-3">
			<div class="min-w-48 flex-1 space-y-1">
				<label for="product-select" class="text-xs font-medium">Producto</label>
				<EntityCombobox
					id="product-select"
					bind:value={selectedProductId}
					items={productItems}
					placeholder="SKU, código o nombre..."
					emptyText="No se encontró el producto."
				/>
			</div>
			<div class="w-20 space-y-1">
				<label for="product-qty" class="text-xs font-medium">Cant.</label>
				<Input id="product-qty" class="h-8" type="number" bind:value={selectedQuantity} min="1" onkeydown={addOnEnter} />
			</div>
			<div class="w-28 space-y-1">
				<label for="product-price" class="text-xs font-medium" title={selectedListPrice > 0 ? `Lista: ${formatMoney(selectedListPrice)}` : undefined}>
					Precio ($)
				</label>
				<Input id="product-price" class="h-8" type="number" step="0.01" bind:value={selectedPrice} min="0.01" onkeydown={addOnEnter} />
			</div>
			<label class="flex h-8 items-center gap-1.5 whitespace-nowrap text-xs font-medium" title="Precio de lista sin promos (clientes que pagan después)">
				<input type="checkbox" class="h-4 w-4" bind:checked={selectedNoPromo} />
				Sin promo
			</label>
			<Button class="h-8" onclick={addToCart} disabled={!selectedProductId || !(selectedPrice > 0)}>
				<PlusIcon class="mr-1 h-4 w-4" /> Agregar
			</Button>
		</div>
		{#if selectedProductId}
			<p class="-mt-2 px-1 text-xs text-muted-foreground">
				{#if selectedListPrice > 0}
					Precio de lista: {formatMoney(selectedListPrice)} — podés cambiarlo. Enter agrega.
				{:else}
					Sin precio cargado: ingresá un precio mayor a 0 para agregarlo.
				{/if}
			</p>
		{/if}

		{#if cart.length > 1}
			<ItemListTools bind:query={itemQuery} bind:sort={itemSort} bind:dir={itemDir} />
		{/if}
		<div class="rounded-md border bg-card">
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Producto</Table.Head>
						<Table.Head class="w-24">Cant.</Table.Head>
						<Table.Head class="text-right">P. unit.</Table.Head>
						<Table.Head class="text-right">Subtotal</Table.Head>
						<Table.Head class="w-10"></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each viewItems(cart, (it) => it.product.name, itemQuery, itemSort, itemDir) as { item } (item.product.id)}
						<Table.Row>
							<Table.Cell class="py-1.5 text-sm">
								<div class="font-medium">{item.product.name}</div>
								{#if item.agreed}
									<div class="text-xs text-muted-foreground">
										Precio del presupuesto
										{#if item.listPrice > 0 && Math.abs(surcharge(surchargePct, quoteSurcharge)(agreedPrice(item.agreed)) - surcharge(surchargePct)(item.listPrice)) > 0.009}
											· hoy {formatMoney(surcharge(surchargePct)(item.listPrice))}
											<button type="button" class="block text-left underline" onclick={() => (item.agreed = undefined)}>Usar precio de hoy</button>
										{/if}
									</div>
								{:else if item.listPrice > 0 && Math.abs(item.unitPrice - item.listPrice) > 0.009}
									<div class="text-xs text-amber-700">lista {formatMoney(item.listPrice)}</div>
								{/if}
								{#each priced.byProduct.get(item.product.id)?.offers ?? [] as offerName}
									<div class="text-xs font-medium text-green-700">Promo: {offerName}</div>
								{/each}
								{#if item.agreed}
									<!-- Offers never touch an agreed price. -->
								{:else if item.noPromo}
									<button type="button" class="text-xs text-muted-foreground underline" onclick={() => (item.noPromo = false)}>Sin promo · aplicar promos</button>
								{:else if priced.byProduct.get(item.product.id)?.offers.length}
									<button type="button" class="text-xs text-muted-foreground underline" onclick={() => (item.noPromo = true)}>Quitar promo</button>
								{/if}
							</Table.Cell>
							<Table.Cell class="py-1.5">
								<Input
									type="number"
									min="1"
									class="h-7 w-20"
									aria-label={`Cantidad de ${item.product.name}`}
									bind:value={item.quantity}
									onchange={() => {
										if (!(item.quantity > 0)) item.quantity = 1;
									}}
								/>
							</Table.Cell>
							<Table.Cell class="py-1.5 text-right text-sm">
								{formatMoney((priced.byProduct.get(item.product.id)?.subtotal ?? 0) / item.quantity)}
								{#if surchargePct}
									<div class="text-xs text-blue-700">+{surchargePct}% reparto</div>
								{/if}
							</Table.Cell>
							<Table.Cell class="py-1.5 text-right text-sm font-bold">
								{formatMoney(priced.byProduct.get(item.product.id)?.subtotal ?? 0)}
							</Table.Cell>
							<Table.Cell class="py-1.5">
								<Button variant="ghost" size="icon" class="h-7 w-7 text-destructive" aria-label={`Quitar ${item.product.name}`} onclick={() => removeFromCart(item.product.id)}>
									<TrashIcon class="h-4 w-4" />
								</Button>
							</Table.Cell>
						</Table.Row>
					{:else}
						<Table.Row>
							<Table.Cell colspan={5} class="h-16 text-center text-sm text-muted-foreground">
								{cart.length ? "Ningún producto del pedido coincide con la búsqueda." : "Sin productos. Buscá uno arriba y apretá Enter."}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>
	</div>

	<div class="sticky top-18 h-fit space-y-3 rounded-md border bg-card p-4">
		<div class="flex items-center gap-2">
			<Button type="button" variant={surchargeOn ? "default" : "outline"} size="sm" aria-pressed={surchargeOn} onclick={() => (surchargeOn = !surchargeOn)}>
				<TruckIcon class="mr-2 h-4 w-4" /> {surchargeOn ? "Quitar recargo reparto" : "Recargo reparto"}
			</Button>
			{#if surchargeOn}
				<Input type="number" min="5" max="10" step="0.5" bind:value={surchargeInput} class="h-8 w-20" aria-label="Porcentaje de recargo (5 a 10)" />
				<span class="text-sm text-muted-foreground">%</span>
			{/if}
		</div>
		<div class="flex items-center justify-between">
			<span class="font-bold">Total ({cart.length} {cart.length === 1 ? "ítem" : "ítems"})</span>
			<span class="text-2xl font-black text-primary">{formatMoney(cartTotal)}</span>
		</div>

		{#if data.quote && Math.abs(cartTotal - data.quote.total) > 0.009}
			<p class="text-xs text-muted-foreground">El presupuesto era de {formatMoney(data.quote.total)}.</p>
		{/if}

		{#if priced.applied.length}
			<div class="space-y-0.5 text-xs text-green-700">
				{#each priced.applied as offer (offer.offerId)}
					<div class="flex justify-between"><span>Promo {offer.name}</span><span>-{formatMoney(offer.discount)}</span></div>
				{/each}
			</div>
		{/if}

		<!-- Submit button is tied to the form through the form attribute -->
		<Button type="submit" form="order-form" class="h-11 w-full text-base" disabled={cart.length === 0 || submitting || needsAccount}>
			{#if submitting}
				Guardando...
			{:else if status === 'QUOTE'}
				Guardar presupuesto
			{:else if !paymentMethod}
				Confirmar pedido
			{:else if paymentMethod === 'ACCOUNT'}
				Confirmar pedido (Cta. Cte.)
			{:else}
				Registrar venta (contado)
			{/if}
		</Button>
		<p class="text-center text-xs text-muted-foreground">
			{#if needsAccount}
				Elegí otro medio de pago o un cliente registrado.
			{:else if status === 'QUOTE'}
				No registra pago, deuda ni factura hasta confirmarlo.
			{:else if paymentMethod === 'ACCOUNT'}
				El monto se imputará a la cuenta del cliente.
			{:else if !paymentMethod}
				Falta elegir cómo paga el cliente.
			{:else}
				Pago al contado: {paymentLabels[paymentMethod]}.
			{/if}
		</p>
		{#if !data.quote && (cart.length || clientId || quoteName || notes)}
			<p class="text-center text-xs text-muted-foreground">
				El pedido queda guardado si salís de esta pantalla.
				{#if confirmingClear}
					<span role="alert">¿Vaciar el pedido?</span>
					<button type="button" class="font-semibold text-destructive underline" onclick={clearDraft}>Sí, vaciar</button>
					<button type="button" class="underline" onclick={() => (confirmingClear = false)}>Cancelar</button>
				{:else}
					<button type="button" class="underline" onclick={() => (confirmingClear = true)}>Vaciar</button>
				{/if}
			</p>
		{/if}
	</div>
</div>
