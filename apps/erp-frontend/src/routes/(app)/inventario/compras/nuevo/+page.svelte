<script lang="ts">
	import { onMount } from "svelte";
	import { enhance } from "$app/forms";
	import { SubmitKey } from "$lib/submit-key";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash";
	import Loader2Icon from "@lucide/svelte/icons/loader-2";
	import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
	import PackagePlusIcon from "@lucide/svelte/icons/package-plus";
	import EntityCombobox, { toProductItems } from "$lib/components/entity-combobox.svelte";
	import ReceiptScanButton, { type ScannedReceipt } from "$lib/components/inventory/receipt-scan-button.svelte";
	import ConfirmDialog from "$lib/components/confirm-dialog.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatDate, formatDateTime, formatMoney } from "$lib/format-price";
	import { WHOLESALE_MARKUP } from "$lib/estimated-cost";
	import { emptyLine, lineTotal, PURCHASE_DRAFT_KEY, purchaseAlert, spreadTotal, toUnits, type PurchaseLine } from "$lib/purchase";

	let { data, form } = $props();

	// Products created from this page are added to the loaded catalogue.
	let customProducts = $state<typeof data.products>([]);
	const productsList = $derived([...data.products, ...customProducts]);
	const productItems = $derived(toProductItems(productsList));
	const productById = $derived(new Map(productsList.map((p) => [p.id, p])));

	let items = $state<PurchaseLine[]>([emptyLine()]);
	let reference = $state("");
	let receiptImage = $state("");
	let receiptTotal = $state<number | null>(null);
	let scanError = $state("");
	let draftReady = $state(false);
	// The combobox reads its label only on mount: bump this when rows are filled by code.
	let epoch = $state(0);

	// Draft survives leaving the page (e.g. to check a price) until the purchase is saved.
	onMount(() => {
		try {
			const d = JSON.parse(localStorage.getItem(PURCHASE_DRAFT_KEY) ?? "null");
			if (d?.items?.length) {
				reference = d.reference ?? "";
				// Older drafts kept the unit cost instead of a pack price.
				items = d.items.map((i: PurchaseLine & { unitCost?: string }) => ({ ...emptyLine(), ...i, price: i.price ?? i.unitCost ?? "" }));
				receiptTotal = d.receiptTotal ?? null;
			}
		} catch {
			localStorage.removeItem(PURCHASE_DRAFT_KEY);
		}
		draftReady = true;
	});

	$effect(() => {
		const draft = JSON.stringify({ reference, items, receiptTotal });
		if (!draftReady) return;
		const filled = reference || items.some((i) => i.productId || i.quantity || i.price);
		if (filled) localStorage.setItem(PURCHASE_DRAFT_KEY, draft);
		else localStorage.removeItem(PURCHASE_DRAFT_KEY);
	});

	const rows = $derived(
		items.map((item) => {
			const product = productById.get(item.productId);
			const units = toUnits(item);
			return {
				product,
				units,
				alert: product && units ? purchaseAlert(units.unitCost, product.last?.cost ?? null, [product.retail, product.wholesale]) : null
			};
		})
	);
	const total = $derived(items.reduce((sum, item) => sum + lineTotal(item), 0));
	const losses = $derived(rows.filter((r) => r.alert?.kind === "loss").map((r) => r.product!.name.trim()));

	function onScan(receipt: ScannedReceipt) {
		const typed = items.filter((i) => i.productId || i.quantity || i.price);
		items = [
			...typed,
			...receipt.items.map((i) => ({
				...emptyLine(),
				rawName: i.rawName,
				productId: i.productId ?? "",
				// What was not read stays empty to be completed, never 1 or $0.
				quantity: i.quantity || "",
				price: i.unitCost || ""
			}))
		];
		reference ||= receipt.reference;
		receiptImage = receipt.image;
		receiptTotal = typed.length ? null : receipt.receiptTotal;
		epoch += 1;
	}

	// Enter inside a row input must not submit the whole purchase: move to the next field instead.
	function nextFieldOnEnter(e: KeyboardEvent) {
		if (e.key !== "Enter") return;
		e.preventDefault();
		const input = e.currentTarget as HTMLInputElement;
		const fields = [...(input.form?.querySelectorAll<HTMLElement>("input:not([type=hidden])") ?? [])];
		fields[fields.indexOf(input) + 1]?.focus();
	}

	function removeItem(index: number) {
		items = items.filter((_, i) => i !== index);
		if (items.length === 0) items = [emptyLine()];
	}

	// Saving: one question at a time (cost over the sale price, purchase loaded twice).
	let formEl = $state<HTMLFormElement | null>(null);
	let submitting = $state(false);
	const submitKey = new SubmitKey();
	let question = $state<"" | "loss" | "repeated">("");
	let lossAccepted = false;
	let repeatAccepted = $state(false);

	async function accept() {
		if (question === "loss") lossAccepted = true;
		else repeatAccepted = true;
		question = "";
		// The hidden `repeat` field must be in the DOM before submitting.
		await Promise.resolve();
		formEl?.requestSubmit();
	}

	// --- Modal de creación rápida de producto manual ---
	let quickCreateOpen = $state(false);
	let quickCreateRowIndex = $state<number | null>(null);
	let quickCreateName = $state('');
	let quickCreateCategoryId = $state('');
	let quickCreateSku = $state('');
	let isCreatingProduct = $state(false);
	let quickCreateError = $state('');

	function openQuickCreate(index: number) {
		quickCreateRowIndex = index;
		quickCreateName = items[index].rawName ?? '';
		quickCreateCategoryId = data.categories[0]?.id || '';
		quickCreateSku = '';
		quickCreateError = '';
		quickCreateOpen = true;
	}

	async function submitQuickCreate() {
		if (!quickCreateName.trim()) {
			quickCreateError = 'El nombre del producto es obligatorio.';
			return;
		}

		isCreatingProduct = true;
		quickCreateError = '';

		try {
			const res = await fetch('/api/catalog/products/quick-create', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: quickCreateName.trim(),
					categoryId: quickCreateCategoryId || undefined,
					sku: quickCreateSku.trim() || undefined
				})
			});

			const json = await res.json();
			if (!res.ok || json.error) {
				throw new Error(json.error || 'Error al crear el producto.');
			}

			const created = json.product;
			customProducts = [...customProducts, { ...created, barcode: null, retail: 0, wholesale: 0, last: null }];

			if (quickCreateRowIndex !== null && items[quickCreateRowIndex]) {
				items[quickCreateRowIndex].productId = created.id;
				epoch += 1;
			}

			quickCreateOpen = false;
		} catch (err: any) {
			quickCreateError = err?.message || 'Error al crear producto.';
		} finally {
			isCreatingProduct = false;
		}
	}
</script>

<PageHeader
	title="Cargar compra"
	description="Anotá la mercadería que entró. El stock y los costos se actualizan solos al guardar."
	back="/inventario/compras"
>
	<ReceiptScanButton onscan={onScan} onerror={(message) => (scanError = message)} />
</PageHeader>

<form
	method="POST"
	enctype="multipart/form-data"
	class="max-w-3xl space-y-4"
	bind:this={formEl}
	use:enhance={({ cancel, formData }) => {
		if (submitting) return cancel();
		if (losses.length && !lossAccepted) {
			question = "loss";
			return cancel();
		}
		if (repeatAccepted) formData.set("repeat", "yes");
		submitKey.attach(formData);
		submitting = true;
		return async ({ result, update }) => {
			submitKey.settle(result);
			if (result.type === "redirect") localStorage.removeItem(PURCHASE_DRAFT_KEY);
			// Keep the loaded rows and supplier when the server rejects the purchase.
			await update({ reset: false });
			submitting = false;
			lossAccepted = false;
			repeatAccepted = false;
			if (result.type === "failure" && result.data?.repeated) question = "repeated";
		};
	}}
>
	{#if form?.error || scanError}
		<div class="rounded-md border border-destructive/20 bg-destructive/10 p-4 font-medium text-destructive" role="alert">
			{scanError || form?.error}
		</div>
	{/if}

	<input
		type="hidden"
		name="items"
		value={JSON.stringify(items.map((item, i) => ({ productId: item.productId, quantity: rows[i].units?.units ?? 0, unitCost: rows[i].units?.unitCost ?? 0 })))}
	/>
	<input type="hidden" name="receiptImage" value={receiptImage} />

	<div class="space-y-1.5 rounded-lg border bg-card p-4">
		<label for="reference" class="text-sm font-medium">Proveedor</label>
		<Input id="reference" name="reference" class="h-11" list="suppliers" autocomplete="off" bind:value={reference} onkeydown={nextFieldOnEnter} placeholder="Ej: Quilmes" />
		<datalist id="suppliers">
			{#each data.suppliers as supplier (supplier)}<option value={supplier}></option>{/each}
		</datalist>
		{#if receiptImage}<p class="text-xs text-muted-foreground">La foto de la factura se guarda con la compra.</p>{/if}
	</div>

	<p class="text-sm text-muted-foreground">
		Si compraste por pack o caja, poné cuántos packs, cuántas unidades trae cada uno y el precio del pack. El sistema hace la cuenta.
	</p>

	{#if receiptTotal && Math.abs(total - receiptTotal) > 5}
		<div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
			<p class="min-w-0 flex-1 basis-60">
				Los productos suman <strong>{formatMoney(total)}</strong> y la factura dice <strong>{formatMoney(receiptTotal)}</strong>.
				Revisá que no falte ninguno. Si están todos, la diferencia suele ser el IVA o un descuento.
			</p>
			<Button type="button" variant="outline" onclick={() => (items = spreadTotal(items, receiptTotal!))} disabled={!total}>Repartir la diferencia</Button>
		</div>
	{/if}

	<!-- Remount when rows are filled by code (draft, photo): the combobox reads its label only on mount. -->
	{#key `${draftReady}-${epoch}`}
		<ol class="space-y-3">
			<!-- Keyed by row object, so removing one never mixes the others. -->
			{#each items as item, index (item)}
				{@const { product, units, alert } = rows[index]}
				<li class="space-y-3 rounded-lg border bg-card p-4">
					<div class="flex items-start gap-2">
						<div class="min-w-0 flex-1 space-y-1">
							<EntityCombobox bind:value={item.productId} items={productItems} placeholder="¿Qué producto entró?" emptyText="No está. Tocá Crear." aria-label="Producto {index + 1}" class="h-11" required />
							{#if item.rawName}<p class="text-xs text-muted-foreground">En la factura dice: “{item.rawName}”</p>{/if}
						</div>
						{#if !item.productId}
							<Button type="button" variant="outline" class="h-11" onclick={() => openQuickCreate(index)}>
								<PackagePlusIcon class="mr-1 size-4" /> Crear
							</Button>
						{/if}
						<Button type="button" variant="ghost" size="icon" class="size-11 text-destructive" aria-label="Quitar producto {index + 1}" onclick={() => removeItem(index)}>
							<TrashIcon class="size-4" />
						</Button>
					</div>

					<div class="grid grid-cols-3 gap-2">
						<label class="flex flex-col justify-between gap-1 text-xs font-medium">
							¿Cuántos?
							<Input class="h-11 text-base" type="number" inputmode="numeric" min="1" step="1" placeholder="10" bind:value={item.quantity} onkeydown={nextFieldOnEnter} required />
						</label>
						<label class="flex flex-col justify-between gap-1 text-xs font-medium">
							Unidades por pack
							<Input class="h-11 text-base" type="number" inputmode="numeric" min="1" step="1" placeholder="1" bind:value={item.pack} onkeydown={nextFieldOnEnter} />
						</label>
						<label class="flex flex-col justify-between gap-1 text-xs font-medium">
							Precio de cada {Number(item.pack) > 1 ? "pack" : "uno"}
							<Input class="h-11 text-base" type="number" inputmode="decimal" min="0" step="0.01" placeholder="$" bind:value={item.price} onkeydown={nextFieldOnEnter} required />
						</label>
					</div>

					{#if units}
						<p class="text-sm">
							Entran <strong>{units.units}</strong> {units.units === 1 ? "unidad" : "unidades"} a <strong>{formatMoney(units.unitCost)}</strong> cada una ·
							<strong>{formatMoney(lineTotal(item))}</strong>
						</p>
					{/if}

					{#if product}
						<div class="space-y-1 text-xs text-muted-foreground">
							{#if product.last}
								<p>
									Última compra: {formatMoney(product.last.cost)} cada una{product.last.supplier ? `, ${product.last.supplier}` : ""}, {formatDate(product.last.date)}
									{#if item.price === "" || item.price == null}
										<button type="button" class="ml-1 font-medium text-foreground underline underline-offset-4" onclick={() => (item.price = Math.round(product.last!.cost * (Number(item.pack) || 1) * 100) / 100)}>Usar ese precio</button>
									{/if}
								</p>
							{/if}
							{#if product.retail || product.wholesale}
								<p>
									Lo vendés a {[product.retail && `${formatMoney(product.retail)} en el local`, product.wholesale && `${formatMoney(product.wholesale)} por mayor`].filter(Boolean).join(" y ")}
								</p>
							{/if}
						</div>
					{/if}

					{#if alert && units && product}
						<div class="rounded-md p-3 text-sm {alert.kind === 'loss' ? 'bg-destructive/10 text-destructive' : 'bg-amber-50 text-amber-900'}" role="status">
							{#if alert.kind === "loss"}
								<strong>Cada unidad te cuesta lo mismo o más de lo que la vendés</strong> ({formatMoney(alert.salePrice)}). Si pusiste el precio del pack, completá “Unidades por pack”.
							{:else if alert.kind === "low"}
								El costo quedó muy bajo. Revisá la cantidad y el precio.
							{:else}
								Subió {alert.percent}% desde la última compra.
								{#if product.wholesale && product.wholesale < units.unitCost * WHOLESALE_MARKUP}
									Para ganar lo de siempre, por mayor debería estar a {formatMoney(Math.ceil(units.unitCost * WHOLESALE_MARKUP))}.
								{/if}
							{/if}
							{#if alert.kind !== "low"}
								<a href="/catalogo/productos/{product.id}" target="_blank" class="font-medium underline underline-offset-4">Cambiar precio de venta</a>
							{/if}
						</div>
					{/if}
				</li>
			{/each}
		</ol>
	{/key}

	<Button type="button" variant="outline" class="h-12 w-full" onclick={() => (items = [...items, emptyLine()])}>
		<PlusIcon class="mr-2 size-4" /> Agregar otro producto
	</Button>

	<div class="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t bg-background py-3">
		<p class="text-sm">
			Total de la compra
			<span class="block text-xl font-bold tabular-nums">{formatMoney(total)}</span>
		</p>
		<div class="flex gap-2">
			<Button variant="ghost" class="h-12" href="/inventario/compras" onclick={() => localStorage.removeItem(PURCHASE_DRAFT_KEY)}>Descartar</Button>
			<Button type="submit" class="h-12 px-6" disabled={submitting}>{submitting ? "Guardando..." : "Guardar compra"}</Button>
		</div>
	</div>
</form>

<ConfirmDialog
	open={question !== ""}
	title={question === "loss" ? "Hay un costo más alto que el precio de venta" : "Esta compra ya parece cargada"}
	description={question === "loss"
		? `Revisá: ${losses.join(", ")}. ¿Guardar igual?`
		: form?.repeated
			? `El ${formatDateTime(form.repeated.at)}${form.repeated.reference ? ` (${form.repeated.reference})` : ""} se cargó una con los mismos productos y cantidades. Si la cargás otra vez, el stock se suma dos veces.`
			: ""}
	confirmLabel={question === "loss" ? "Guardar igual" : "Es otra compra, guardar"}
	cancelLabel="Volver"
	variant="default"
	onconfirm={accept}
	oncancel={() => (question = "")}
/>

<!-- Modal de creación rápida de producto manual -->
<Dialog.Root bind:open={quickCreateOpen}>
	<Dialog.Content class="sm:max-w-[440px]">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2">
				<PackagePlusIcon class="h-5 w-5 text-primary" />
				<span>Crear Producto Rápido</span>
			</Dialog.Title>
			<Dialog.Description>
				Creá el producto en el catálogo y vincúlalo inmediatamente a esta fila de compra.
			</Dialog.Description>
		</Dialog.Header>

		{#if quickCreateError}
			<div class="p-3 text-xs bg-destructive/10 text-destructive border border-destructive/20 rounded-md">
				{quickCreateError}
			</div>
		{/if}

		<div class="space-y-4 py-2">
			<div class="space-y-1.5">
				<label for="qc-name" class="text-xs font-semibold">Nombre del Producto *</label>
				<Input
					id="qc-name"
					bind:value={quickCreateName}
					placeholder="Ej. Cerveza Corona 710cc"
				/>
			</div>

			<div class="space-y-1.5">
				<label for="qc-cat" class="text-xs font-semibold">Categoría *</label>
				<select
					id="qc-cat"
					bind:value={quickCreateCategoryId}
					class="w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				>
					{#each data.categories as cat}
						<option value={cat.id}>{cat.name}</option>
					{/each}
				</select>
			</div>

			<div class="space-y-1.5">
				<label for="qc-sku" class="text-xs font-semibold">Código / SKU (opcional)</label>
				<Input
					id="qc-sku"
					bind:value={quickCreateSku}
					placeholder="Ej. CORONA-710"
				/>
			</div>
		</div>

		<Dialog.Footer class="gap-2 sm:gap-0">
			<Button
				variant="outline"
				type="button"
				disabled={isCreatingProduct}
				onclick={() => (quickCreateOpen = false)}
			>
				Cancelar
			</Button>
			<Button
				type="button"
				disabled={isCreatingProduct}
				onclick={submitQuickCreate}
				class="gap-1.5"
			>
				{#if isCreatingProduct}
					<Loader2Icon class="h-4 w-4 animate-spin" />
					<span>Guardando...</span>
				{:else}
					<CheckCircle2Icon class="h-4 w-4" />
					<span>Crear y Vincular</span>
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
