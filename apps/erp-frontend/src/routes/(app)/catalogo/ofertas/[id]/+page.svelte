<script lang="ts">
	import ConfirmDialog from "$lib/components/confirm-dialog.svelte";
	import { untrack } from "svelte";
	import type { SubmitFunction } from "@sveltejs/kit";
	import { enhance } from "$app/forms";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import SparklesIcon from "@lucide/svelte/icons/sparkles";
	import PackageIcon from "@lucide/svelte/icons/package";
	import LayersIcon from "@lucide/svelte/icons/layers";
	import EntityCombobox, { toProductItems } from "$lib/components/entity-combobox.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import FieldError from "$lib/components/field-error.svelte";
	import { formatMoney } from "$lib/format-price";
	import { round2 } from "$lib/utils";
	import { listPrice } from "../list-price";
	import { isPositivePrice, onEnter, promoAutoName } from "$lib/offer-form";
	import type { PageData, ActionData } from "./$types";

	type Product = PageData["products"][number];
	type ComboRow = { product: Product; quantity: number };

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const productItems = $derived(toProductItems(data.products));

	function findProduct(id: string): Product | undefined {
		return data.products.find((p) => p.id === id);
	}

	// Modalidades disponibles
	const MODES = [
		{ id: "PROMO_PAY_X", icon: SparklesIcon, title: "Promo 3x2 / Lleva X Paga Y", text: "Atada al precio de lista del producto. Se actualiza sola si el precio cambia." },
		{ id: "COMBO", icon: PackageIcon, title: "Combo de productos", text: "Varios productos distintos juntos. A precio fijo o con % de descuento atado." },
		{ id: "QTY_BREAK", icon: LayersIcon, title: "Escala por volumen / cantidad", text: "Precio especial a partir de cierta cantidad (ej. llevando 10 o más, todas a $1.000 c/u)." }
	] as const;
	const PRESETS = [[3, 2], [2, 1], [4, 3], [6, 5]] as const;

	function initialValues() {
		const offer = data.offer;
		const promo = offer.discountType === "PAY_X_GET_Y";
		const first = offer.items[0];
		const scale = !promo && offer.type === "QTY_BREAK" ? first : undefined;
		const mode: (typeof MODES)[number]["id"] = promo ? "PROMO_PAY_X" : offer.type === "COMBO" ? "COMBO" : "QTY_BREAK";
		const comboPriceMode: "FIXED" | "PERCENTAGE" = offer.discountType === "PERCENTAGE" ? "PERCENTAGE" : "FIXED";
		const comboItems: ComboRow[] = offer.type === "COMBO" ? offer.items.flatMap((item) => {
			const product = findProduct(item.productId) ?? (item.product as unknown as Product);
			return product ? [{ product, quantity: item.quantity }] : [];
		}) : [];
		return {
			id: offer.id, mode, name: offer.name,
			promoProductId: promo ? first?.productId ?? "" : "",
			promoBuyQty: promo ? first?.quantity ?? 3 : 3,
			promoPayQty: promo ? offer.payQuantity ?? 2 : 2,
			comboItems, comboPriceMode,
			comboDiscountPercent: Number(offer.discountPercent ?? 10),
			comboTotalPrice: Number(offer.totalPrice ?? 0),
			selectedComboProductId: "", selectedComboQuantity: 1,
			selectedScaleProductId: scale?.productId ?? "",
			selectedScaleQuantity: scale?.quantity ?? 10,
			selectedScalePrice: scale ? Number(offer.totalPrice ?? 0) : 0
		};
	}

	const initial = untrack(initialValues);
	let currentId = initial.id;
	let mode = $state(initial.mode);
	let name = $state(initial.name);
	let promoProductId = $state(initial.promoProductId);
	let promoBuyQty = $state(initial.promoBuyQty);
	let promoPayQty = $state(initial.promoPayQty);
	let comboItems = $state(initial.comboItems);
	let comboPriceMode = $state(initial.comboPriceMode);
	let comboDiscountPercent = $state(initial.comboDiscountPercent);
	let comboTotalPrice = $state(initial.comboTotalPrice);
	let selectedComboProductId = $state(initial.selectedComboProductId);
	let selectedComboQuantity = $state(initial.selectedComboQuantity);
	let selectedScaleProductId = $state(initial.selectedScaleProductId);
	let selectedScaleQuantity = $state(initial.selectedScaleQuantity);
	let selectedScalePrice = $state(initial.selectedScalePrice);
	const selectedPromoProd = $derived(promoProductId ? findProduct(promoProductId) : undefined);

	// The stored name keeps following buy/pay only if it is still the auto-generated one.
	let promoNameManuallyEdited = $state(
		untrack(() => !selectedPromoProd || name !== promoAutoName(promoBuyQty, promoPayQty, selectedPromoProd.name))
	);

	$effect(() => {
		if (mode === "PROMO_PAY_X" && selectedPromoProd && !promoNameManuallyEdited) {
			name = promoAutoName(promoBuyQty, promoPayQty, selectedPromoProd.name);
		}
	});

	// Leaving promo mode drops the auto name so it never becomes the combo/scale name.
	function selectMode(next: typeof mode) {
		if (
			next !== mode &&
			selectedPromoProd &&
			name === promoAutoName(promoBuyQty, promoPayQty, selectedPromoProd.name)
		) {
			name = "";
		}
		mode = next;
	}

	$effect(() => {
		if (data.offer.id === currentId) return;
		untrack(() => {
			({ id: currentId, mode, name, promoProductId, promoBuyQty, promoPayQty,
				comboItems, comboPriceMode, comboDiscountPercent, comboTotalPrice,
				selectedComboProductId, selectedComboQuantity, selectedScaleProductId,
				selectedScaleQuantity, selectedScalePrice } = initialValues());
			promoNameManuallyEdited = !selectedPromoProd || name !== promoAutoName(promoBuyQty, promoPayQty, selectedPromoProd.name);
			confirmDelete = false;
		});
	});

	let confirmDelete = $state(false);
	let deleteForm: HTMLFormElement;

	function addComboItem() {
		if (!selectedComboProductId || selectedComboQuantity <= 0) return;
		const prod = findProduct(selectedComboProductId);
		if (!prod) return;

		const existing = comboItems.find((i) => i.product.id === prod.id);
		if (existing) {
			existing.quantity += selectedComboQuantity;
		} else {
			comboItems.push({ product: prod, quantity: selectedComboQuantity });
		}

		selectedComboProductId = "";
		selectedComboQuantity = 1;
	}

	function removeComboItem(productId: string) {
		comboItems = comboItems.filter((i) => i.product.id !== productId);
	}

	// Cálculos de combo
	const comboSumListPrices = $derived(
		comboItems.reduce((sum, item) => sum + listPrice(item.product) * item.quantity, 0)
	);

	const comboCalculatedPrice = $derived(
		comboPriceMode === "PERCENTAGE"
			? round2(comboSumListPrices * (1 - comboDiscountPercent / 100))
			: comboTotalPrice
	);

	// Cálculos de promo 3x2
	const promoListUnitPrice = $derived(selectedPromoProd ? listPrice(selectedPromoProd) : 0);
	const promoTotalPrice = $derived(round2(promoListUnitPrice * promoPayQty));
	const promoEffectiveUnitPrice = $derived(
		promoBuyQty > 0 ? round2(promoTotalPrice / promoBuyQty) : 0
	);
	const promoSavingsAmount = $derived(round2(promoListUnitPrice * (promoBuyQty - promoPayQty)));
	const promoSavingsPercent = $derived(
		promoListUnitPrice * promoBuyQty > 0 ? Math.round((promoSavingsAmount / (promoListUnitPrice * promoBuyQty)) * 100) : 0
	);

	const itemsJson = $derived.by(() => {
		if (mode === "PROMO_PAY_X") {
			return promoProductId
				? JSON.stringify([{ productId: promoProductId, quantity: promoBuyQty }])
				: "[]";
		}
		if (mode === "COMBO") {
			return JSON.stringify(comboItems.map((i) => ({ productId: i.product.id, quantity: i.quantity })));
		}
		return selectedScaleProductId
			? JSON.stringify([
					{
						productId: selectedScaleProductId,
						quantity: selectedScaleQuantity,
						totalPrice: selectedScalePrice
					}
				])
			: "[]";
	});

	const canSubmit = $derived.by(() => {
		if (mode === "PROMO_PAY_X") {
			return Boolean(promoProductId && promoBuyQty > promoPayQty && promoPayQty >= 1);
		}
		if (mode === "COMBO") {
			return (
				comboItems.length > 0 &&
				name.trim().length >= 3 &&
				(comboPriceMode === "PERCENTAGE"
					? comboDiscountPercent > 0 && comboDiscountPercent <= 100
					: isPositivePrice(comboTotalPrice))
			);
		}
		return Boolean(selectedScaleProductId && selectedScaleQuantity >= 1 && isPositivePrice(selectedScalePrice));
	});

	let submitting = $state(false);
	const submit: SubmitFunction = ({ cancel }) => {
		if (submitting) return cancel();
		submitting = true;
		return async ({ update }) => {
			try {
				await update();
			} finally {
				submitting = false;
			}
		};
	};
</script>

<PageHeader
	title="Editar Oferta: {data.offer.name}"
	description="Modificá las condiciones, productos o precios de esta oferta."
	back="/catalogo/ofertas"
>
	<div class="flex items-center gap-2">
		<form method="POST" action="?/toggleActive" use:enhance={submit}>
			<Button type="submit" disabled={submitting} variant={data.offer.isActive ? "outline" : "default"}>
				{data.offer.isActive ? "Desactivar" : "Activar"}
			</Button>
		</form>
		<form
			method="POST"
			action="?/delete"
			bind:this={deleteForm}
			use:enhance={submit}
		>
			<Button type="button" disabled={submitting} onclick={() => (confirmDelete = true)} variant="destructive">
				<TrashIcon class="mr-1.5 h-4 w-4" />
				Eliminar
			</Button>
		</form>
	</div>
</PageHeader>

<div class="max-w-3xl space-y-6">
	<!-- Selector de modalidad -->
	<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
		{#each MODES as m (m.id)}
			<button
				type="button"
				aria-pressed={mode === m.id}
				onclick={() => selectMode(m.id)}
				class="flex flex-col items-start p-4 rounded-xl border-2 text-left transition-all {mode === m.id ? 'border-primary bg-primary/5 shadow-sm' : 'border-border hover:border-muted-foreground/30 bg-card'}"
			>
				<div class="flex items-center gap-2 mb-1">
					<m.icon class="h-5 w-5 {mode === m.id ? 'text-primary' : 'text-muted-foreground'}" />
					<span class="font-semibold text-sm">{m.title}</span>
				</div>
				<p class="text-xs text-muted-foreground">{m.text}</p>
			</button>
		{/each}
	</div>

	<form method="POST" action="?/save" use:enhance={submit} class="space-y-6">
		{#if form?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{form.error}
			</div>
		{/if}
		<FieldError errors={form?.errors} name="itemsJson" />

		<input type="hidden" name="mode" value={mode} />
		<input type="hidden" name="itemsJson" value={itemsJson} />

		<!-- ==================== MODO 1: PROMO 3x2 (Llevá X Pagá Y) ==================== -->
		{#if mode === "PROMO_PAY_X"}
			<div class="border rounded-xl p-6 space-y-5 bg-card shadow-sm">
				<div class="border-b pb-4">
					<div class="flex items-center justify-between gap-2">
						<h3 class="text-lg font-bold flex items-center gap-2">
							<SparklesIcon class="h-5 w-5 text-amber-500" />
							Configurar Promo (Atada al precio de lista)
						</h3>
						<Badge variant="outline" class="bg-blue-50 text-blue-700 border-blue-200">
							Dinámica / Autoajustable
						</Badge>
					</div>
					<p class="text-xs text-muted-foreground mt-1">
						Al cobrar en caja, el sistema calcula el precio en base al precio vigente de este producto en el catálogo.
					</p>
				</div>

				<!-- Selección de Producto -->
				<div class="space-y-1.5">
					<label for="promo-product" class="text-sm font-semibold">Producto en promoción *</label>
					<EntityCombobox
						id="promo-product"
						bind:value={promoProductId}
						items={productItems}
						placeholder="Escribí el nombre o código del producto..."
						emptyText="No se encontró el producto."
					/>
				</div>

				<!-- Presets rápidos -->
				<div class="space-y-2">
					<span class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Promociones frecuentes</span>
					<div class="flex flex-wrap gap-2">
						{#each PRESETS as [buy, pay] (buy)}
							<Button
								type="button"
								variant={promoBuyQty === buy && promoPayQty === pay ? 'default' : 'outline'}
								size="sm"
								onclick={() => { promoBuyQty = buy; promoPayQty = pay; }}
							>
								{buy}x{pay} <span class="text-[11px] opacity-80 ml-1.5">(Llevá {buy}, Pagá {pay})</span>
							</Button>
						{/each}
					</div>
				</div>

				<!-- Inputs de cantidades -->
				<div class="grid grid-cols-2 gap-4">
					<div class="space-y-1.5">
						<label for="promo-buy-qty" class="text-sm font-medium">El cliente se lleva</label>
						<div class="relative">
							<Input
								id="promo-buy-qty"
								type="number"
								min="2"
								bind:value={promoBuyQty}
								class="pr-20 text-lg font-bold"
							/>
							<span class="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-medium">unidades</span>
						</div>
					</div>

					<div class="space-y-1.5">
						<label for="promo-pay-qty" class="text-sm font-medium">Y paga solamente</label>
						<div class="relative">
							<Input
								id="promo-pay-qty"
								name="payQuantity"
								type="number"
								min="1"
								max={promoBuyQty - 1}
								bind:value={promoPayQty}
								class="pr-20 text-lg font-bold"
							/>
							<span class="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-medium">unidades</span>
						</div>
						<FieldError errors={form?.errors} name="payQuantity" />
					</div>
				</div>

				<!-- Nombre en ticket / caja -->
				<div class="space-y-1.5 pt-2">
					<label for="promo-name" class="text-sm font-medium">Nombre visible en ticket / pantalla</label>
					<Input
						id="promo-name"
						name="name"
						bind:value={name}
						oninput={() => { promoNameManuallyEdited = true; }}
						placeholder="Ej: Promo 3x2 Cerveza Quilmes"
					/>
				</div>

				<!-- Simulación en vivo -->
				{#if selectedPromoProd}
					<div class="rounded-lg bg-amber-500/10 border border-amber-500/20 p-4 space-y-2 text-sm">
						<div class="flex items-center justify-between">
							<span class="text-muted-foreground">Precio de lista unitario:</span>
							<span class="font-semibold">{formatMoney(promoListUnitPrice)}</span>
						</div>
						<div class="flex items-center justify-between text-base font-bold text-amber-900 dark:text-amber-300 pt-2 border-t border-amber-500/20">
							<span>Total de la promo ({promoBuyQty} unidades):</span>
							<span>{formatMoney(promoTotalPrice)}</span>
						</div>
						<div class="flex items-center justify-between text-xs text-muted-foreground">
							<span>Precio unitario equivalente en la promo:</span>
							<span class="font-medium text-foreground">{formatMoney(promoEffectiveUnitPrice)} c/u ({promoSavingsPercent}% de ahorro)</span>
						</div>
					</div>
				{/if}
			</div>

		<!-- ==================== MODO 2: COMBO DE PRODUCTOS ==================== -->
		{:else if mode === "COMBO"}
			<div class="border rounded-xl p-6 space-y-5 bg-card shadow-sm">
				<div class="border-b pb-4">
					<h3 class="text-lg font-bold flex items-center gap-2">
						<PackageIcon class="h-5 w-5 text-violet-500" />
						Configurar Combo
					</h3>
					<p class="text-xs text-muted-foreground mt-1">
						Agrupá varios productos diferentes que se venden juntos.
					</p>
				</div>

				<div class="space-y-1.5">
					<label for="combo-name" class="text-sm font-semibold">Nombre del combo *</label>
					<Input
						id="combo-name"
						name="name"
						bind:value={name}
						placeholder="Ej: Combo Fernet + 2 Cocas 2.25L"
					/>
					<FieldError errors={form?.errors} name="name" />
				</div>

				<!-- Tipo de precio del combo -->
				<div class="space-y-2">
					<span class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Modalidad de precio</span>
					<div class="grid grid-cols-2 gap-3">
						<label class="flex items-start gap-3 p-3 rounded-lg border cursor-pointer hover:bg-muted/50 {comboPriceMode === 'FIXED' ? 'border-primary bg-primary/5' : ''}">
							<input
								type="radio"
								name="comboPriceMode"
								value="FIXED"
								bind:group={comboPriceMode}
								class="mt-1"
							/>
							<div>
								<span class="text-sm font-semibold block">Precio Fijo</span>
								<span class="text-xs text-muted-foreground">Monto exacto en pesos que no cambia</span>
							</div>
						</label>

						<label class="flex items-start gap-3 p-3 rounded-lg border cursor-pointer hover:bg-muted/50 {comboPriceMode === 'PERCENTAGE' ? 'border-primary bg-primary/5' : ''}">
							<input
								type="radio"
								name="comboPriceMode"
								value="PERCENTAGE"
								bind:group={comboPriceMode}
								class="mt-1"
							/>
							<div>
								<span class="text-sm font-semibold block">Descuento % atado a lista</span>
								<span class="text-xs text-muted-foreground">Se recalcula si suben los precios</span>
							</div>
						</label>
					</div>
				</div>

				{#if comboPriceMode === "FIXED"}
					<div class="space-y-1.5">
						<label for="combo-total-price" class="text-sm font-medium">Precio final del combo ($)</label>
						<Input
							id="combo-total-price"
							name="totalPrice"
							type="number"
							step="0.01"
							bind:value={comboTotalPrice}
							min="0"
						/>
						<FieldError errors={form?.errors} name="totalPrice" />
						{#if !isPositivePrice(comboTotalPrice)}
							<p class="text-xs text-destructive">El precio del combo debe ser mayor a $0.</p>
						{/if}
						{#if comboSumListPrices > 0}
							<p class="text-xs text-muted-foreground">
								Suma de precios de lista: {formatMoney(comboSumListPrices)}
								{#if comboTotalPrice < comboSumListPrices}
									<strong class="text-green-600 ml-1">
										(Ahorro: {formatMoney(comboSumListPrices - comboTotalPrice)})
									</strong>
								{/if}
							</p>
						{/if}
					</div>
				{:else}
					<div class="space-y-2 bg-violet-500/10 border border-violet-500/20 p-4 rounded-lg">
						<label for="combo-discount-percent" class="text-sm font-semibold text-violet-950 dark:text-violet-200">
							Porcentaje de descuento sobre la suma de listas (%)
						</label>
						<div class="flex items-center gap-3">
							<Input
								id="combo-discount-percent"
								name="discountPercent"
								type="number"
								min="1"
								max="100"
								bind:value={comboDiscountPercent}
								class="w-32 font-bold text-lg"
							/>
							<span class="text-lg font-bold text-violet-900 dark:text-violet-300">% OFF</span>
						</div>
						<FieldError errors={form?.errors} name="discountPercent" />
						<div class="flex items-center justify-between text-xs text-violet-800 pt-2 border-t border-violet-200">
							<span>Suma precios de lista: <strong>{formatMoney(comboSumListPrices)}</strong></span>
							<span>Precio estimado del combo: <strong class="text-sm text-violet-900">{formatMoney(comboCalculatedPrice)}</strong></span>
						</div>
					</div>
				{/if}

				<!-- Agregar productos al combo -->
				<div class="space-y-3 pt-2">
					<span class="text-sm font-semibold">Productos del combo</span>
					<div class="flex items-end gap-2 flex-wrap">
						<div class="flex-1 min-w-48 space-y-1">
							<label for="combo-add-product" class="text-xs text-muted-foreground">Producto</label>
							<EntityCombobox
								id="combo-add-product"
								bind:value={selectedComboProductId}
								items={productItems}
								placeholder="Escribí SKU o nombre..."
								emptyText="No se encontró el producto."
							/>
						</div>
						<div class="w-24 space-y-1">
							<label for="combo-add-qty" class="text-xs text-muted-foreground">Cant.</label>
							<Input id="combo-add-qty" type="number" bind:value={selectedComboQuantity} min="1" onkeydown={onEnter(addComboItem)} />
						</div>
						<Button type="button" onclick={addComboItem} disabled={!selectedComboProductId}>
							<PlusIcon class="h-4 w-4 mr-1.5" /> Agregar
						</Button>
					</div>

					<div class="rounded-md border">
						<Table.Root>
							<Table.Body>
								{#each comboItems as item (item.product.id)}
									{@const itemPrice = listPrice(item.product)}
									<Table.Row>
										<Table.Cell class="py-2 font-medium">{item.product.name}</Table.Cell>
										<Table.Cell class="py-2 text-right text-muted-foreground">{formatMoney(itemPrice)} c/u</Table.Cell>
										<Table.Cell class="py-2 text-right font-bold">x{item.quantity}</Table.Cell>
										<Table.Cell class="py-2 text-right font-semibold">{formatMoney(itemPrice * item.quantity)}</Table.Cell>
										<Table.Cell class="w-10 py-2">
											<Button
												type="button"
												variant="ghost"
												size="icon"
												class="h-8 w-8 text-destructive"
												onclick={() => removeComboItem(item.product.id)}
											>
												<TrashIcon class="h-4 w-4" />
											</Button>
										</Table.Cell>
									</Table.Row>
								{:else}
									<Table.Row>
										<Table.Cell colspan={5} class="h-16 text-center text-muted-foreground">
											Agregá los productos que componen este combo.
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
				</div>
			</div>

		<!-- ==================== MODO 3: ESCALA DE CANTIDAD FIJA ==================== -->
		{:else}
			<div class="border rounded-xl p-6 space-y-4 bg-card shadow-sm">
				<div class="border-b pb-4">
					<h3 class="text-lg font-bold flex items-center gap-2">
						<LayersIcon class="h-5 w-5 text-gray-700" />
						Escala de cantidad a precio fijo
					</h3>
					<p class="text-xs text-muted-foreground mt-1">
						Mismo producto con precio por volumen (ej. a partir de 10 unidades, todas van al precio unitario de escala).
					</p>
				</div>

				<div class="space-y-1.5">
					<label for="scale-name" class="text-sm font-medium">Nombre de la oferta</label>
					<Input
						id="scale-name"
						name="name"
						bind:value={name}
						placeholder="Vacío = nombre del producto + cantidad"
					/>
				</div>

				<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
					<div class="space-y-1">
						<label for="scale-product" class="text-xs text-muted-foreground">Producto</label>
						<EntityCombobox
							id="scale-product"
							bind:value={selectedScaleProductId}
							items={productItems}
							placeholder="Escribí SKU o nombre..."
							emptyText="No se encontró el producto."
						/>
					</div>
					<div class="space-y-1">
						<label for="scale-qty" class="text-xs text-muted-foreground">Cantidad mínima (umbral)</label>
						<Input id="scale-qty" type="number" bind:value={selectedScaleQuantity} min="1" onkeydown={onEnter(() => document.getElementById("scale-price")?.focus())} />
					</div>
					<div class="space-y-1">
						<label for="scale-price" class="text-xs text-muted-foreground">Precio total por esa cantidad ($)</label>
						<Input
							id="scale-price"
							type="number"
							step="0.01"
							bind:value={selectedScalePrice}
							min="0"
						/>
						{#if !isPositivePrice(selectedScalePrice)}
							<p class="text-xs text-destructive">El precio de la escala debe ser mayor a $0.</p>
						{:else if selectedScaleQuantity > 0}
							<p class="text-xs text-muted-foreground">
								Unitario: <strong>{formatMoney(selectedScalePrice / selectedScaleQuantity)} c/u</strong>
							</p>
						{/if}
					</div>
				</div>
			</div>
		{/if}

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/catalogo/ofertas">Cancelar</Button>
			<Button type="submit" disabled={submitting || !canSubmit}>Guardar Cambios</Button>
		</div>
	</form>
</div>

<ConfirmDialog open={confirmDelete} title="¿Eliminar esta oferta definitivamente?"
	description={data.offer.name} confirmLabel="Eliminar"
	oncancel={() => (confirmDelete = false)}
	onconfirm={() => { confirmDelete = false; deleteForm.requestSubmit(); }} />
