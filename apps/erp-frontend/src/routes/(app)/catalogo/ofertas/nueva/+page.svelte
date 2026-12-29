<script lang="ts">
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
	import FieldError, { invalid } from "$lib/components/field-error.svelte";
	import { formatMoney } from "$lib/format-price";
	import { round2 } from "$lib/utils";
	import { listPrice } from "../list-price";
	import { isPositivePrice, onEnter, promoAutoName } from "$lib/offer-form";
	import type { PageData } from "./$types";

	type Product = PageData["products"][number];
	type ComboRow = { product: Product; quantity: number };
	type ScaleRow = { product: Product; quantity: number; totalPrice: number };

	let { data, form } = $props();

	const productItems = $derived(toProductItems(data.products));

	// Modalidad: el server deriva type/discountType a partir de esto.
	const MODES = [
		{ id: "PROMO_PAY_X", icon: SparklesIcon, title: "Promo 3x2 / Lleva X Paga Y", text: "Atada al precio de lista del producto. Se actualiza sola si el precio cambia." },
		{ id: "COMBO", icon: PackageIcon, title: "Combo de productos", text: "Varios productos distintos juntos. A precio fijo o con % de descuento atado." },
		{ id: "QTY_BREAK", icon: LayersIcon, title: "Escala por volumen / cantidad", text: "Precio especial a partir de cierta cantidad (ej. llevando 10 o más, todas a $1.000 c/u)." }
	] as const;
	const PRESETS = [[3, 2], [2, 1], [4, 3], [6, 5]] as const;

	// Initial values only (?combo=...&nombre=...): the user reviews, sets the price and submits.
	const prefill = untrack(() => data.prefill);

	let mode = $state<(typeof MODES)[number]["id"]>(prefill?.mode ?? "PROMO_PAY_X");
	let name = $state(prefill?.name ?? "");

	// --- Estado Promo 3x2 ---
	let promoProductId = $state("");
	let promoBuyQty = $state(3);
	let promoPayQty = $state(2);
	let promoNameManuallyEdited = $state(false);

	const selectedPromoProd = $derived(promoProductId ? findProduct(promoProductId) : undefined);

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

	// --- Estado Combo ---
	let comboItems = $state<ComboRow[]>(
		(prefill?.items ?? []).flatMap(({ productId, quantity }) => {
			const product = findProduct(productId);
			return product ? [{ product, quantity }] : [];
		})
	);
	let comboPriceMode = $state<"FIXED" | "PERCENTAGE">("FIXED");
	let comboDiscountPercent = $state(10);
	let comboTotalPrice = $state(0);
	let selectedComboProductId = $state("");
	let selectedComboQuantity = $state(1);

	// --- Estado Escalas fijas ---
	let scales = $state<ScaleRow[]>([]);
	let selectedScaleProductId = $state("");
	let selectedScaleQuantity = $state(1);
	let selectedScalePrice = $state(0);

	function findProduct(id: string) {
		return data.products.find((p) => p.id === id);
	}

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

	function addScale() {
		if (!selectedScaleProductId || selectedScaleQuantity <= 0 || !isPositivePrice(selectedScalePrice)) return;
		const prod = findProduct(selectedScaleProductId);
		if (!prod) return;

		const existing = scales.find(
			(s) => s.product.id === prod.id && s.quantity === selectedScaleQuantity
		);
		if (existing) {
			existing.totalPrice = selectedScalePrice;
		} else {
			scales.push({
				product: prod,
				quantity: selectedScaleQuantity,
				totalPrice: selectedScalePrice
			});
		}

		selectedScaleProductId = "";
		selectedScaleQuantity = 1;
		selectedScalePrice = 0;
	}

	function removeScale(index: number) {
		scales = scales.filter((_, i) => i !== index);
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

	const itemsJson = $derived.by(() => {
		if (mode === "PROMO_PAY_X") {
			return promoProductId
				? JSON.stringify([{ productId: promoProductId, quantity: promoBuyQty }])
				: "[]";
		}
		if (mode === "COMBO") {
			return JSON.stringify(comboItems.map((i) => ({ productId: i.product.id, quantity: i.quantity })));
		}
		return JSON.stringify(
			scales.map((s) => ({
				productId: s.product.id,
				quantity: s.quantity,
				totalPrice: s.totalPrice
			}))
		);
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
		return scales.length > 0;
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
	title="Nueva Oferta / Combo"
	description="Promociones estilo 3x2 atadas al precio del producto, combos y escalas de cantidad."
	back="/catalogo/ofertas"
/>

<div class="max-w-3xl space-y-6">
	{#if prefill && prefill.missingCount > 0}
		<p role="status" class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
			{prefill.missingCount === 1
				? "1 producto sugerido no se pudo cargar"
				: `${prefill.missingCount} productos sugeridos no se pudieron cargar`} (inactivo, inexistente o con cantidad inválida). Revisá el combo antes de crearlo.
		</p>
	{/if}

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

	<form method="POST" use:enhance={submit} class="space-y-6">
		{#if form?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{form.error}
			</div>
		{/if}
		<FieldError errors={form?.errors} name="itemsJson" />

		<input type="hidden" name="mode" value={mode} />
		<input type="hidden" name="itemsJson" value={itemsJson} />

		<!-- ==================== MODO 1: PROMO 3x2 (Llevá X Pagá Y) ==================== -->
		{#if mode === 'PROMO_PAY_X'}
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
						<label for="promo-pay-qty" class="text-sm font-medium">El cliente solo paga</label>
						<div class="relative">
							<Input
								id="promo-pay-qty"
								name="payQuantity"
								type="number"
								min="1"
								max={promoBuyQty - 1}
								bind:value={promoPayQty}
								class="pr-20 text-lg font-bold"
								{...invalid(form?.errors, "payQuantity")}
							/>
							<span class="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-medium">unidades</span>
						</div>
						<FieldError errors={form?.errors} name="payQuantity" />
					</div>
				</div>

				<!-- Panel de simulación en vivo -->
				{#if selectedPromoProd}
					{@const unitPrice = listPrice(selectedPromoProd)}
					{@const normalTotal = promoBuyQty * unitPrice}
					{@const promoTotal = promoPayQty * unitPrice}
					{@const savings = normalTotal - promoTotal}
					{@const savingsPercent = normalTotal > 0 ? Math.round((savings / normalTotal) * 100) : 0}
					<div class="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-3">
						<div class="flex items-center justify-between text-xs text-blue-900 font-semibold border-b border-blue-200 pb-2">
							<span>Simulación con el precio de lista actual</span>
							<span>Precio de lista: {formatMoney(unitPrice)}</span>
						</div>
						<div class="grid grid-cols-3 gap-2 text-center">
							<div class="bg-white/80 p-2.5 rounded-lg border border-blue-100">
								<p class="text-[11px] text-muted-foreground">Normal ({promoBuyQty} u.)</p>
								<p class="text-base font-bold text-gray-500 line-through">{formatMoney(normalTotal)}</p>
							</div>
							<div class="bg-white p-2.5 rounded-lg border-2 border-blue-500 shadow-sm">
								<p class="text-[11px] text-blue-700 font-semibold">Total Promo ({promoPayQty} u.)</p>
								<p class="text-lg font-black text-blue-700">{formatMoney(promoTotal)}</p>
							</div>
							<div class="bg-white/80 p-2.5 rounded-lg border border-green-200">
								<p class="text-[11px] text-green-700 font-semibold">Ahorro cliente</p>
								<p class="text-base font-bold text-green-600">{formatMoney(savings)} ({savingsPercent}%)</p>
							</div>
						</div>
						<p class="text-[11px] text-blue-800 leading-relaxed">
							💡 <strong>Atado al producto:</strong> Si mañana el precio de {selectedPromoProd.name} sube o baja en el catálogo, la promo se recalcula automáticamente en caja cobrando {promoPayQty} unidades al precio del día.
						</p>
					</div>
				{/if}

				<!-- Nombre de la promo -->
				<div class="space-y-1.5">
					<label for="promo-name" class="text-sm font-medium">Nombre visible en caja y ticket</label>
					<Input
						id="promo-name"
						name="name"
						bind:value={name}
						oninput={() => { promoNameManuallyEdited = true; }}
						placeholder="Ej. 3x2 Cerveza Quilmes Clásica 1L"
					/>
				</div>
			</div>

		<!-- ==================== MODO 2: COMBO DE PRODUCTOS ==================== -->
		{:else if mode === 'COMBO'}
			<div class="border rounded-xl p-6 space-y-5 bg-card shadow-sm">
				<div class="border-b pb-4">
					<h3 class="text-lg font-bold flex items-center gap-2">
						<PackageIcon class="h-5 w-5 text-indigo-500" />
						Datos del Combo
					</h3>
					<p class="text-xs text-muted-foreground mt-1">
						Combiná varios productos y definí si se cobra a precio fijo o con descuento porcentual atado al catálogo.
					</p>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
					<div class="space-y-1.5">
						<label for="combo-name" class="text-sm font-semibold">Nombre del combo *</label>
						<Input
							id="combo-name"
							name="name"
							bind:value={name}
							placeholder="Ej. Combo Fernet Branca + 2 Coca Cola"
							required
							{...invalid(form?.errors, "name")}
						/>
						<FieldError errors={form?.errors} name="name" />
					</div>

					<div class="space-y-1.5">
						<label for="combo-price-mode" class="text-sm font-semibold">Modalidad de precio</label>
						<select
							id="combo-price-mode"
							name="comboPriceMode"
							bind:value={comboPriceMode}
							class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
						>
							<option value="FIXED">Precio fijo en pesos ($)</option>
							<option value="PERCENTAGE">Descuento % atado a precios de lista</option>
						</select>
					</div>
				</div>

				{#if comboPriceMode === 'FIXED'}
					<div class="space-y-1.5">
						<label for="combo-total-price" class="text-sm font-semibold">Precio Total del Combo ($) *</label>
						<Input
							id="combo-total-price"
							name="totalPrice"
							type="number"
							step="0.01"
							bind:value={comboTotalPrice}
							placeholder="Ej. 18000"
							{...invalid(form?.errors, "totalPrice")}
						/>
						<FieldError errors={form?.errors} name="totalPrice" />
						{#if !isPositivePrice(comboTotalPrice)}
							<p class="text-xs text-destructive">El precio del combo debe ser mayor a $0.</p>
						{/if}
						<p class="text-xs text-muted-foreground">Precio fijo final sin importar cambios en los productos individuales.</p>
					</div>
				{:else}
					<div class="space-y-1.5 rounded-xl border border-violet-200 bg-violet-50/50 p-4">
						<label for="combo-discount-percent" class="text-sm font-semibold text-violet-900">Descuento sobre precios de lista (%) *</label>
						<div class="flex items-center gap-3">
							<Input
								id="combo-discount-percent"
								name="discountPercent"
								type="number"
								min="1"
								max="100"
								step="0.5"
								bind:value={comboDiscountPercent}
								class="w-32 text-lg font-bold"
								{...invalid(form?.errors, "discountPercent")}
							/>
							<span class="text-sm font-medium text-violet-800">% de descuento sobre la suma de los productos</span>
						</div>
						<FieldError errors={form?.errors} name="discountPercent" />
						<div class="flex items-center justify-between text-xs text-violet-800 pt-2 border-t border-violet-200">
							<span>Suma precios de lista: <strong>{formatMoney(comboSumListPrices)}</strong></span>
							<span>Precio estimado del combo: <strong class="text-sm text-violet-900">{formatMoney(comboCalculatedPrice)}</strong></span>
						</div>
						<p class="text-[11px] text-violet-700">
							💡 <strong>Atado al catálogo:</strong> Si sube el precio de alguno de los productos del combo, el total del combo se actualiza solo aplicando el {comboDiscountPercent}% de descuento.
						</p>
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
						Escalas de cantidad a precio fijo
					</h3>
					<p class="text-xs text-muted-foreground mt-1">
						Mismo producto con precios por volumen (ej. a partir de 10 unidades, todas van al precio de escala).
					</p>
				</div>

				<div class="space-y-1.5">
					<label for="scale-name" class="text-sm font-medium">Nombre base (opcional)</label>
					<Input
						id="scale-name"
						name="name"
						bind:value={name}
						placeholder="Vacío = nombre del producto + cantidad"
					/>
				</div>

				<div class="flex items-end gap-2 flex-wrap">
					<div class="flex-1 min-w-48 space-y-1">
						<label for="scale-product" class="text-xs text-muted-foreground">Producto</label>
						<EntityCombobox
							id="scale-product"
							bind:value={selectedScaleProductId}
							items={productItems}
							placeholder="Escribí SKU o nombre..."
							emptyText="No se encontró el producto."
						/>
					</div>
					<div class="w-24 space-y-1">
						<label for="scale-qty" class="text-xs text-muted-foreground">Cant.</label>
						<Input id="scale-qty" type="number" bind:value={selectedScaleQuantity} min="1" onkeydown={onEnter(addScale)} />
					</div>
					<div class="w-32 space-y-1">
						<label for="scale-price" class="text-xs text-muted-foreground">Precio total ($)</label>
						<Input
							id="scale-price"
							type="number"
							step="0.01"
							bind:value={selectedScalePrice}
							min="0"
							onkeydown={onEnter(addScale)}
						/>
					</div>
					<Button type="button" onclick={addScale} disabled={!selectedScaleProductId || !isPositivePrice(selectedScalePrice)}>
						<PlusIcon class="h-4 w-4 mr-1.5" /> Agregar escala
					</Button>
				</div>
				{#if selectedScaleProductId && !isPositivePrice(selectedScalePrice)}
					<p class="text-xs text-destructive">El precio de la escala debe ser mayor a $0.</p>
				{/if}

				<div class="rounded-md border">
					<Table.Root>
						<Table.Body>
							{#each scales as scale, index (`${scale.product.id}-${scale.quantity}`)}
								<Table.Row>
									<Table.Cell class="py-2 font-medium">{scale.product.name}</Table.Cell>
									<Table.Cell class="py-2 text-right font-bold">x{scale.quantity}+</Table.Cell>
									<Table.Cell class="py-2 text-right font-semibold">
										{formatMoney(scale.totalPrice)}
										<span class="text-xs font-normal text-muted-foreground ml-1">({formatMoney(scale.totalPrice / scale.quantity)} c/u)</span>
									</Table.Cell>
									<Table.Cell class="w-10 py-2">
										<Button
											type="button"
											variant="ghost"
											size="icon"
											class="h-8 w-8 text-destructive"
											onclick={() => removeScale(index)}
										>
											<TrashIcon class="h-4 w-4" />
										</Button>
									</Table.Cell>
								</Table.Row>
							{:else}
								<Table.Row>
									<Table.Cell colspan={4} class="h-16 text-center text-muted-foreground">
										Sin escalas agregadas. Agregá 3x, 6x, 12x del producto con su precio fijo.
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			</div>
		{/if}

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/catalogo/ofertas">Cancelar</Button>
			<Button type="submit" disabled={submitting || !canSubmit}>Crear Oferta</Button>
		</div>
	</form>
</div>
