<script lang="ts">
	import { goto } from "$app/navigation";
	import { enhance } from "$app/forms";
	import { onMount } from "svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash";
	import CameraIcon from "@lucide/svelte/icons/camera";
	import Loader2Icon from "@lucide/svelte/icons/loader-2";
	import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
	import PackagePlusIcon from "@lucide/svelte/icons/package-plus";
	import EntityCombobox, { toProductItems } from "$lib/components/entity-combobox.svelte";
	import ReceiptScanModal from "$lib/components/inventory/receipt-scan-modal.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatMoney } from "$lib/format-price";
	import ItemListTools from "$lib/components/item-list-tools.svelte";
	import { viewItems, type ItemSort } from "$lib/table-sort";

	let { data, form } = $props();

	// Catálogo local reactivo con Svelte 5 (combina data.products y creados al vuelo)
	let customProducts = $state<any[]>([]);
	const productsList = $derived([...data.products, ...customProducts]);
	const productItems = $derived(toProductItems(productsList));

	// Estado de la compra manual
	let items = $state<Array<{
		productId: string;
		quantity: number | string;
		unitCost: number | string;
	}>>([
		{ productId: '', quantity: '', unitCost: '' }
	]);

	// Draft survives leaving the page (e.g. to check a price) until the purchase is saved.
	const DRAFT_KEY = "erp:purchase-draft";
	let reference = $state("");
	let draftReady = $state(false);

	onMount(() => {
		try {
			const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
			if (d && !form && d.items?.length) {
				reference = d.reference ?? "";
				items = d.items;
			}
		} catch {
			localStorage.removeItem(DRAFT_KEY);
		}
		draftReady = true;
	});

	$effect(() => {
		const draft = JSON.stringify({ reference, items });
		if (!draftReady) return;
		const filled = reference || items.some((i) => i.productId || i.quantity || i.unitCost);
		if (filled) localStorage.setItem(DRAFT_KEY, draft);
		else localStorage.removeItem(DRAFT_KEY);
	});

	// Modal de escaneo inteligente
	let scanModalOpen = $state(false);

	// Total estimado de la compra
	const totalEstimado = $derived(
		items.reduce((acc, it) => acc + (Number(it.quantity) || 0) * (Number(it.unitCost) || 0), 0)
	);

	// Seguimiento de producto previo por renglón para auto-completar costo de compra
	// Sin $state: el effect lo lee y lo escribe, reactivo = loop infinito.
	let lastProductIds: string[] = [];
	$effect(() => {
		items.forEach((item, index) => {
			const prev = lastProductIds[index];
			if (item.productId && item.productId !== prev) {
				const prod = productsList.find((p) => p.id === item.productId);
				const currentAvgCost = Number(prod?.inventory?.avgCost ?? 0);
				if ((item.unitCost === '' || item.unitCost === 0 || item.unitCost === '0') && currentAvgCost > 0) {
					item.unitCost = currentAvgCost;
				}
			}
		});
		lastProductIds = items.map((i) => i.productId);
	});

	let submitting = $state(false);

	let itemQuery = $state("");
	let itemSort = $state<ItemSort>("added");
	let itemDir = $state<"asc" | "desc">("asc");
	const productName = (item: { productId: string }) => productsList.find((p) => p.id === item.productId)?.name ?? "";

	// Enter inside a row input must not submit the whole purchase: move to the next field instead.
	function nextFieldOnEnter(e: KeyboardEvent) {
		if (e.key !== 'Enter') return;
		e.preventDefault();
		const input = e.currentTarget as HTMLInputElement;
		const fields = [...(input.form?.querySelectorAll<HTMLElement>('input:not([type=hidden])') ?? [])];
		fields[fields.indexOf(input) + 1]?.focus();
	}

	function addItem() {
		items = [...items, { productId: '', quantity: '', unitCost: '' }];
	}

	function removeItem(index: number) {
		items = items.filter((_, i) => i !== index);
		if (items.length === 0) {
			items = [{ productId: '', quantity: '', unitCost: '' }];
		}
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
		quickCreateName = '';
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
			customProducts = [...customProducts, created];

			if (quickCreateRowIndex !== null && items[quickCreateRowIndex]) {
				items[quickCreateRowIndex].productId = created.id;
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
	title="Ingreso de Compra"
	description="Registrá la mercadería para incrementar stock y actualizar el costo promedio ponderado."
	back="/inventario/compras"
>
	<!-- Botón de Escaneo con Foto y WAC -->
	<Button
		type="button"
		variant="default"
		class="bg-blue-600 hover:bg-blue-700 text-white gap-2 shadow-sm font-semibold"
		onclick={() => (scanModalOpen = true)}
	>
		<CameraIcon class="h-4 w-4" />
		<span>Escanear Recibo / Foto</span>
	</Button>
</PageHeader>

<div class="max-w-5xl space-y-6">
	<form
		method="POST"
		class="space-y-6"
		use:enhance={() => {
			submitting = true;
			return async ({ result, update }) => {
				if (result.type === "redirect") localStorage.removeItem(DRAFT_KEY);
				// Keep the loaded rows and reference when the server rejects the purchase.
				await update({ reset: false });
				submitting = false;
			};
		}}
	>
		{#if form?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{form.error}
			</div>
		{/if}

		<!-- Serializado oculto de items para la acción POST del servidor -->
		<input type="hidden" name="items" value={JSON.stringify(items)} />

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<div class="space-y-2 max-w-lg">
				<label for="reference" class="text-sm font-medium leading-none">
					Referencia / Proveedor / Nro. Remito
				</label>
				<Input 
					id="reference" 
					name="reference"
					bind:value={reference} 
					placeholder="Ej. Factura A 0001-4929 - Cervecería Quilmes" 
				/>
				<p class="text-xs text-muted-foreground">
					Comprobante o remito de origen.
				</p>
			</div>

			<div class="space-y-4 pt-4">
				<div class="flex items-center justify-between">
					<div>
						<h3 class="text-lg font-semibold">Detalle de Compra</h3>
						<p class="text-xs text-muted-foreground">Podés modificar cualquier producto, cantidad o costo antes de guardar.</p>
					</div>
					<Button type="button" variant="outline" size="sm" onclick={addItem}>
						<PlusIcon class="mr-2 h-4 w-4" />
						Agregar Fila
					</Button>
				</div>

				{#if items.length > 1}
					<ItemListTools bind:query={itemQuery} bind:sort={itemSort} bind:dir={itemDir} placeholder="Buscar en la compra..." />
				{/if}
				<div class="rounded-md border bg-background overflow-x-auto">
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head class="w-[50%]">Producto en Catálogo *</Table.Head>
								<Table.Head class="w-[15%] text-right">Cantidad *</Table.Head>
								<Table.Head class="w-[20%] text-right">Costo Unitario ($) *</Table.Head>
								<Table.Head class="w-[15%] text-right">Subtotal ($)</Table.Head>
								<Table.Head class="w-[50px] text-center"></Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							<!-- Remount once after the draft restores: the combobox reads its label only on mount. -->
							{#key draftReady}
							<!-- Keyed by row object: the combobox keeps its label when the view reorders. -->
							{#each viewItems(items, productName, itemQuery, itemSort, itemDir) as { item, index } (item)}
								<Table.Row>
									<Table.Cell>
										<div class="flex items-center gap-2">
											<div class="flex-1">
												<EntityCombobox
													bind:value={item.productId}
													items={productItems}
													placeholder="Escribí SKU o nombre..."
													emptyText="No se encontró el producto."
													required
												/>
											</div>
											{#if !item.productId}
												<Button
													type="button"
													variant="outline"
													size="sm"
													class="text-xs h-8 shrink-0 gap-1 text-primary hover:text-primary"
													onclick={() => openQuickCreate(index)}
												>
													<PackagePlusIcon class="h-3.5 w-3.5" />
													<span>Crear</span>
												</Button>
											{/if}
										</div>
									</Table.Cell>

									<Table.Cell class="text-right align-top pt-2.5">
										<Input 
											type="number" 
											min="1" 
											step="1"
											placeholder="Cant."
											class="text-right h-8"
											bind:value={item.quantity}
											onkeydown={nextFieldOnEnter}
											required
										/>
									</Table.Cell>

									<Table.Cell class="text-right align-top pt-2.5">
										<Input 
											type="number" 
											min="0" 
											step="0.01" 
											placeholder="Costo"
											class="text-right h-8 font-mono"
											bind:value={item.unitCost}
											onkeydown={nextFieldOnEnter}
											required
										/>
									</Table.Cell>

									<Table.Cell class="text-right font-medium text-sm align-top pt-3 font-mono">
										{formatMoney((Number(item.quantity) || 0) * (Number(item.unitCost) || 0))}
									</Table.Cell>

									<Table.Cell class="text-center align-top pt-2">
										<Button 
											type="button" 
											variant="ghost" 
											size="icon" 
											class="text-destructive hover:bg-destructive/10 h-8 w-8"
											onclick={() => removeItem(index)}
										>
											<TrashIcon class="h-4 w-4" />
										</Button>
									</Table.Cell>
								</Table.Row>
							{/each}
							{/key}
						</Table.Body>
					</Table.Root>
				</div>

				<!-- Barra de resumen de totales -->
				<div class="flex items-center justify-between p-4 bg-muted/40 rounded-lg border">
					<div class="text-sm text-muted-foreground">
						Total de ítems: <strong class="text-foreground">{items.length}</strong>
					</div>
					<div class="text-base font-semibold">
						Total estimado de compra: 
						<span class="text-xl font-bold text-primary ml-1 font-mono">
							{formatMoney(totalEstimado)}
						</span>
					</div>
				</div>
			</div>
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/inventario/compras" onclick={() => localStorage.removeItem(DRAFT_KEY)}>Cancelar</Button>
			<Button type="submit" size="lg" class="font-semibold" disabled={submitting}>
				{submitting ? "Guardando..." : "Guardar Compra"}
			</Button>
		</div>
	</form>
</div>

<!-- Modal de Escaneo con IA & WAC -->
<ReceiptScanModal
	bind:open={scanModalOpen}
	products={data.products}
	categories={data.categories}
	onSuccess={() => goto('/inventario/compras')}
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
