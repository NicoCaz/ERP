<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash";
	import CameraIcon from "@lucide/svelte/icons/camera";
	import Loader2Icon from "@lucide/svelte/icons/loader-2";
	import SparklesIcon from "@lucide/svelte/icons/sparkles";
	import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
	import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
	import PackagePlusIcon from "@lucide/svelte/icons/package-plus";
	import EntityCombobox, { toProductItems } from "$lib/components/entity-combobox.svelte";

	let { data, form } = $props();

	// Catálogo local reactivo con Svelte 5 (combina data.products y creados al vuelo)
	let customProducts = $state<any[]>([]);
	const productsList = $derived([...(data.products || []), ...customProducts]);
	const productItems = $derived(toProductItems(productsList));

	// Estado de la compra
	let referenceValue = $state('');
	let items = $state<Array<{
		productId: string;
		quantity: number;
		unitCost: number;
		rawName?: string;
		unmatched?: boolean;
	}>>([
		{ productId: '', quantity: 1, unitCost: 0 }
	]);

	// Total estimado de la compra
	const totalEstimado = $derived(
		items.reduce((acc, it) => acc + (Number(it.quantity) || 0) * (Number(it.unitCost) || 0), 0)
	);

	function addItem() {
		items = [...items, { productId: '', quantity: 1, unitCost: 0 }];
	}

	function removeItem(index: number) {
		items = items.filter((_, i) => i !== index);
		if (items.length === 0) {
			items = [{ productId: '', quantity: 1, unitCost: 0 }];
		}
	}

	// --- Escaneo de comprobante por foto ---
	let fileInput = $state<HTMLInputElement | null>(null);
	let isScanning = $state(false);
	let scanError = $state('');
	let scanStats = $state<{ total: number; matched: number; unmatched: number } | null>(null);

	// Compresión nativa en canvas
	function compressImage(file: File, maxDim = 1600, quality = 0.82): Promise<{ base64: string; mimeType: string }> {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = (e) => {
				const img = new Image();
				img.onload = () => {
					let width = img.width;
					let height = img.height;
					if (width > maxDim || height > maxDim) {
						if (width > height) {
							height = Math.round((height * maxDim) / width);
							width = maxDim;
						} else {
							width = Math.round((width * maxDim) / height);
							height = maxDim;
						}
					}
					const canvas = document.createElement('canvas');
					canvas.width = width;
					canvas.height = height;
					const ctx = canvas.getContext('2d');
					if (!ctx) {
						resolve({ base64: e.target?.result as string, mimeType: file.type || 'image/jpeg' });
						return;
					}
					ctx.drawImage(img, 0, 0, width, height);
					resolve({ base64: canvas.toDataURL('image/jpeg', quality), mimeType: 'image/jpeg' });
				};
				img.onerror = reject;
				img.src = e.target?.result as string;
			};
			reader.onerror = reject;
			reader.readAsDataURL(file);
		});
	}

	async function handleFileSelect(event: Event) {
		const target = event.target as HTMLInputElement;
		const file = target.files?.[0];
		if (!file) return;

		isScanning = true;
		scanError = '';
		scanStats = null;

		try {
			const { base64, mimeType } = await compressImage(file);
			const res = await fetch('/api/inventory/scan-receipt', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ imageBase64: base64, mimeType })
			});

			const json = await res.json();
			if (!res.ok || json.error) {
				throw new Error(json.error || 'Error al analizar la imagen del comprobante.');
			}

			if (json.reference && !referenceValue) {
				referenceValue = json.reference;
			}

			if (Array.isArray(json.items) && json.items.length > 0) {
				let matched = 0;
				let unmatched = 0;

				const mapped = json.items.map((i: any) => {
					const isMatched = Boolean(i.productId);
					if (isMatched) matched++;
					else unmatched++;

					return {
						productId: i.productId || '',
						quantity: Number(i.quantity) || 1,
						unitCost: Number(i.unitCost) || 0,
						rawName: i.rawName || '',
						unmatched: !isMatched
					};
				});

				items = mapped;
				scanStats = { total: mapped.length, matched, unmatched };
			} else {
				scanError = 'No se detectaron líneas de productos en la foto ingresada.';
			}
		} catch (err: any) {
			scanError = err?.message || 'Ocurrió un error al procesar la foto.';
		} finally {
			isScanning = false;
			if (fileInput) fileInput.value = '';
		}
	}

	// --- Modal de creación rápida de producto ---
	let quickCreateOpen = $state(false);
	let quickCreateRowIndex = $state<number | null>(null);
	let quickCreateName = $state('');
	let quickCreateCategoryId = $state('');
	let quickCreateSku = $state('');
	let isCreatingProduct = $state(false);
	let quickCreateError = $state('');

	function openQuickCreate(index: number) {
		quickCreateRowIndex = index;
		quickCreateName = items[index].rawName || '';
		quickCreateCategoryId = data.categories?.[0]?.id || '';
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
			// Incorporamos el producto nuevo al catálogo local
			customProducts = [...customProducts, created];

			// Asignamos el producto a la fila
			if (quickCreateRowIndex !== null && items[quickCreateRowIndex]) {
				items[quickCreateRowIndex].productId = created.id;
				items[quickCreateRowIndex].unmatched = false;
			}

			quickCreateOpen = false;
		} catch (err: any) {
			quickCreateError = err?.message || 'Error al crear producto.';
		} finally {
			isCreatingProduct = false;
		}
	}
</script>

<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
	<div class="flex items-center space-x-4">
		<Button variant="outline" size="icon" href="/inventario">
			<ChevronLeftIcon class="h-4 w-4" />
		</Button>
		<div>
			<h2 class="text-3xl font-bold tracking-tight">Ingreso de Compra</h2>
			<p class="text-muted-foreground">
				Registrá la mercadería para incrementar stock y actualizar el costo promedio ponderado.
			</p>
		</div>
	</div>

	<!-- Botón de Escaneo con Foto -->
	<div class="flex items-center gap-2">
		<input
			type="file"
			accept="image/*"
			capture="environment"
			class="hidden"
			bind:this={fileInput}
			onchange={handleFileSelect}
		/>
		<Button
			type="button"
			variant="default"
			class="bg-blue-600 hover:bg-blue-700 text-white gap-2 shadow-sm font-semibold"
			disabled={isScanning}
			onclick={() => fileInput?.click()}
		>
			{#if isScanning}
				<Loader2Icon class="h-4 w-4 animate-spin" />
				<span>Analizando comprobante...</span>
			{:else}
				<CameraIcon class="h-4 w-4" />
				<span>Escanear Recibo / Foto</span>
			{/if}
		</Button>
	</div>
</div>

<div class="max-w-5xl space-y-6">
	{#if scanError}
		<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium flex items-center gap-2">
			<AlertTriangleIcon class="h-5 w-5 shrink-0" />
			<span>{scanError}</span>
		</div>
	{/if}

	{#if scanStats}
		<div class="p-4 rounded-md bg-primary/10 border border-primary/20 text-primary flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
			<div class="flex items-center gap-2">
				<SparklesIcon class="h-5 w-5 text-primary shrink-0" />
				<div>
					<p class="font-semibold text-sm sm:text-base">
						Comprobante analizado con éxito
					</p>
					<p class="text-xs sm:text-sm text-muted-foreground">
						Se detectaron <strong>{scanStats.total}</strong> productos: 
						<span class="text-emerald-600 dark:text-emerald-400 font-medium">{scanStats.matched} vinculados</span>, 
						{#if scanStats.unmatched > 0}
							<span class="text-amber-600 dark:text-amber-400 font-medium">{scanStats.unmatched} pendientes de vincular</span>.
						{:else}
							<span>todos reconocidos.</span>
						{/if}
						Revisá las cantidades y costos antes de guardar.
					</p>
				</div>
			</div>
			<Badge variant="outline" class="bg-background text-xs">Revisión requerida</Badge>
		</div>
	{/if}

	<form method="POST" class="space-y-6">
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
					bind:value={referenceValue}
					placeholder="Ej. Factura A 0001-4929 - Cervecería Quilmes" 
				/>
				<p class="text-xs text-muted-foreground">
					Comprobante o remito de origen. Si escaneás una foto, se inferirá automáticamente.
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
							{#each items as item, index}
								<Table.Row class={item.unmatched || !item.productId ? 'bg-amber-500/5' : ''}>
									<Table.Cell>
										<div class="space-y-1.5">
											<div class="flex items-center gap-2">
												<div class="flex-1">
													<EntityCombobox
														bind:value={item.productId}
														items={productItems}
														placeholder="Escribí SKU o nombre..."
														emptyText="No se encontró el producto."
														required
														onchange={() => {
															if (item.productId) item.unmatched = false;
														}}
													/>
												</div>
												{#if !item.productId}
													<Button
														type="button"
														variant="outline"
														size="sm"
														class="text-xs h-9 shrink-0 gap-1 text-primary hover:text-primary"
														onclick={() => openQuickCreate(index)}
													>
														<PackagePlusIcon class="h-3.5 w-3.5" />
														<span>Crear</span>
													</Button>
												{/if}
											</div>

											<!-- Indicador de texto de la foto -->
											{#if item.rawName}
												<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
													{#if item.unmatched || !item.productId}
														<Badge variant="destructive" class="text-[10px] px-1.5 py-0 h-4 bg-amber-600 hover:bg-amber-600">
															No vinculado
														</Badge>
													{:else}
														<Badge variant="secondary" class="text-[10px] px-1.5 py-0 h-4 text-emerald-600 dark:text-emerald-400">
															Macheado
														</Badge>
													{/if}
													<span class="truncate max-w-[280px]">Leído: "{item.rawName}"</span>
												</div>
											{/if}
										</div>
									</Table.Cell>

									<Table.Cell class="text-right align-top pt-3">
										<Input 
											type="number" 
											min="1" 
											step="1"
											class="text-right"
											bind:value={item.quantity}
											required
										/>
									</Table.Cell>

									<Table.Cell class="text-right align-top pt-3">
										<Input 
											type="number" 
											min="0" 
											step="0.01" 
											class="text-right"
											bind:value={item.unitCost}
											required
										/>
									</Table.Cell>

									<Table.Cell class="text-right font-medium text-sm align-top pt-4">
										${((Number(item.quantity) || 0) * (Number(item.unitCost) || 0)).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
									</Table.Cell>

									<Table.Cell class="text-center align-top pt-3">
										<Button 
											type="button" 
											variant="ghost" 
											size="icon" 
											class="text-destructive hover:bg-destructive/10 h-9 w-9"
											onclick={() => removeItem(index)}
										>
											<TrashIcon class="h-4 w-4" />
										</Button>
									</Table.Cell>
								</Table.Row>
							{/each}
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
						<span class="text-xl font-bold text-primary ml-1">
							${totalEstimado.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
						</span>
					</div>
				</div>
			</div>
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/inventario">Cancelar</Button>
			<Button type="submit" size="lg" class="font-semibold">Guardar Compra</Button>
		</div>
	</form>
</div>

<!-- Modal de creación rápida de producto para ítems no reconocidos -->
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
					{#each (data.categories || []) as cat}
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
