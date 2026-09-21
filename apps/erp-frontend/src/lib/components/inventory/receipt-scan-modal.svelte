<script lang="ts">
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import CameraIcon from "@lucide/svelte/icons/camera";
	import UploadIcon from "@lucide/svelte/icons/upload";
	import Loader2Icon from "@lucide/svelte/icons/loader-2";
	import SparklesIcon from "@lucide/svelte/icons/sparkles";
	import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
	import AlertTriangleIcon from "@lucide/svelte/icons/alert-triangle";
	import PackagePlusIcon from "@lucide/svelte/icons/package-plus";
	import TrashIcon from "@lucide/svelte/icons/trash";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
	import RotateCwIcon from "@lucide/svelte/icons/rotate-cw";
	import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
	import EntityCombobox, { toProductItems } from "$lib/components/entity-combobox.svelte";

	let {
		open = $bindable(false),
		products = [],
		categories = [],
		onSuccess
	}: {
		open?: boolean;
		products?: any[];
		categories?: any[];
		onSuccess?: () => void;
	} = $props();

	// Catálogo dinámico para incorporar productos creados al vuelo
	let customProducts = $state<any[]>([]);
	const productsList = $derived([...(products || []), ...customProducts]);
	const productItems = $derived(toProductItems(productsList));

	// Estados del escaneo
	let fileInput = $state<HTMLInputElement | null>(null);
	let isAnalyzing = $state(false);
	let isSubmitting = $state(false);
	let errorMsg = $state('');
	let imageBase64 = $state('');
	let referenceValue = $state('');
	let receiptTotal = $state<number | null>(null);
	let items = $state<Array<{
		rawName: string;
		packNote?: string;
		productId: string;
		quantity: number;
		unitCost: number;
		unmatched?: boolean;
	}>>([]);

	// Total acumulado
	const totalCalculado = $derived(
		items.reduce((acc, it) => acc + (Number(it.quantity) || 0) * (Number(it.unitCost) || 0), 0)
	);

	// Validación para confirmar
	const hasUnmatchedOrInvalid = $derived(
		items.length === 0 ||
		items.some((i) => !i.productId || Number(i.quantity) <= 0 || Number(i.unitCost) < 0)
	);

	// Compresión nativa en canvas (evita enviar imágenes pesadas al backend)
	function compressImage(file: File, maxDim = 2400, quality = 0.90): Promise<{ base64: string; mimeType: string }> {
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
							width = maxDim;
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

		isAnalyzing = true;
		errorMsg = '';
		items = [];

		try {
			const { base64, mimeType } = await compressImage(file);
			imageBase64 = base64;

			const res = await fetch('/api/inventory/scan-receipt', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ imageBase64: base64, mimeType })
			});

			const json = await res.json();
			if (!res.ok || json.error) {
				throw new Error(json.error || 'Error al analizar la imagen del comprobante.');
			}

			if (json.reference) {
				referenceValue = json.reference;
			}
			receiptTotal = json.receiptTotal ? Number(json.receiptTotal) : null;

			if (Array.isArray(json.items) && json.items.length > 0) {
				items = json.items.map((i: any) => ({
					rawName: i.rawName || '',
					packNote: i.packNote || undefined,
					productId: i.productId || '',
					quantity: Number(i.quantity) || 1,
					unitCost: Number(i.unitCost) || 0,
					unmatched: !i.productId
				}));
			} else {
				errorMsg = 'No se detectaron líneas de productos en la foto ingresada.';
			}
		} catch (err: any) {
			errorMsg = err?.message || 'Ocurrió un error al procesar la foto.';
		} finally {
			isAnalyzing = false;
			if (fileInput) fileInput.value = '';
		}
	}

	function resetScan() {
		imageBase64 = '';
		items = [];
		referenceValue = '';
		receiptTotal = null;
		errorMsg = '';
	}

	function addItem() {
		items = [...items, { rawName: '', productId: '', quantity: 1, unitCost: 0, unmatched: true }];
	}

	function removeItem(index: number) {
		items = items.filter((_, i) => i !== index);
	}

	// Cálculo reactivo de WAC para mostrar en la fila
	function getWacProjection(productId: string, quantity: number, unitCost: number) {
		if (!productId) return null;
		const prod = productsList.find((p) => p.id === productId);
		if (!prod) return null;

		const stockActual = prod.inventory?.quantity ?? 0;
		const wacActual = Number(prod.inventory?.avgCost ?? 0);
		const qty = Number(quantity) || 0;
		const cost = Number(unitCost) || 0;

		let nuevoWac = cost;
		if (stockActual > 0 && qty > 0) {
			nuevoWac = Math.round(((stockActual * wacActual + qty * cost) / (stockActual + qty)) * 100) / 100;
		}

		return {
			stockActual,
			wacActual,
			nuevoWac,
			diff: nuevoWac - wacActual
		};
	}

	// --- Quick Create Producto ---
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
		quickCreateCategoryId = categories?.[0]?.id || '';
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
				throw new Error(json.error || 'Error al crear producto.');
			}

			const created = json.product;
			customProducts = [...customProducts, created];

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

	// --- Guardar Compra Definitiva ---
	async function handleConfirmPurchase() {
		if (hasUnmatchedOrInvalid) return;

		isSubmitting = true;
		errorMsg = '';

		try {
			const res = await fetch('/api/inventory/purchases', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					reference: referenceValue.trim() || undefined,
					receiptImageBase64: imageBase64 || undefined,
					items: items.map((i) => ({
						productId: i.productId,
						quantity: Number(i.quantity),
						unitCost: Number(i.unitCost)
					}))
				})
			});

			const json = await res.json();
			if (!res.ok || json.error) {
				throw new Error(json.error || 'Error al guardar la compra.');
			}

			open = false;
			resetScan();
			if (onSuccess) {
				onSuccess();
			} else {
				window.location.reload();
			}
		} catch (err: any) {
			errorMsg = err?.message || 'Ocurrió un error al guardar la compra.';
		} finally {
			isSubmitting = false;
		}
	}

	function formatMoney(n: number): string {
		return '$' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-6xl max-h-[92vh] flex flex-col p-6 overflow-hidden">
		<Dialog.Header class="shrink-0 pb-3 border-b">
			<div class="flex items-center justify-between">
				<Dialog.Title class="text-xl font-bold flex items-center gap-2">
					<CameraIcon class="h-5 w-5 text-primary" />
					<span>Carga de Compra por Recibo / Factura</span>
				</Dialog.Title>
				{#if imageBase64 && !isAnalyzing}
					<Button variant="ghost" size="sm" class="h-8 gap-1.5 text-xs text-muted-foreground" onclick={resetScan}>
						<RefreshCwIcon class="h-3.5 w-3.5" />
						Subir otra foto
					</Button>
				{/if}
			</div>
			<Dialog.Description class="text-xs">
				Subí la foto del comprobante para extraer productos, calcular unidades y actualizar automáticamente el costo promedio (WAC).
			</Dialog.Description>
		</Dialog.Header>

		{#if errorMsg}
			<div class="mt-3 p-3 text-sm bg-destructive/10 text-destructive border border-destructive/20 rounded-md flex items-center gap-2 shrink-0">
				<AlertTriangleIcon class="h-4 w-4 shrink-0" />
				<span>{errorMsg}</span>
			</div>
		{/if}

		<!-- PASO 1: Subida de foto inicial -->
		{#if !imageBase64 && !isAnalyzing}
			<div class="flex-1 flex flex-col items-center justify-center p-8 my-auto text-center space-y-4">
				<input
					type="file"
					accept="image/*"
					capture="environment"
					class="hidden"
					bind:this={fileInput}
					onchange={handleFileSelect}
				/>
				<div 
					class="border-2 border-dashed border-muted-foreground/30 hover:border-primary/50 transition-colors rounded-xl p-10 max-w-lg w-full flex flex-col items-center justify-center cursor-pointer bg-muted/20 hover:bg-muted/40"
					onclick={() => fileInput?.click()}
					role="button"
					tabindex="0"
					onkeydown={(e) => { if (e.key === 'Enter') fileInput?.click(); }}
				>
					<div class="h-16 w-16 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-4 shadow-inner">
						<UploadIcon class="h-8 w-8" />
					</div>
					<h3 class="font-semibold text-lg">Hacé clic para subir o sacar foto</h3>
					<p class="text-sm text-muted-foreground mt-1 max-w-sm">
						Soporta facturas comerciales (A, B, C), remitos o tickets de compra en formato JPG o PNG.
					</p>
					<Button class="mt-5 gap-2 font-medium">
						<CameraIcon class="h-4 w-4" />
						Seleccionar Comprobante
					</Button>
				</div>
			</div>
		{:else if isAnalyzing}
			<!-- Estado de carga / procesando con IA -->
			<div class="flex-1 flex flex-col items-center justify-center p-12 text-center space-y-4 my-auto">
				<Loader2Icon class="h-10 w-10 text-primary animate-spin" />
				<div class="space-y-1">
					<h3 class="font-semibold text-lg">Analizando comprobante con IA...</h3>
					<p class="text-sm text-muted-foreground">
						Identificando bultos, desglosando unidades, calculando costos unitarios y macheando con tu catálogo.
					</p>
				</div>
			</div>
		{:else}
			<!-- PASO 2: Split View (Foto + Tabla de verificación y WAC) -->
			<div class="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 overflow-hidden pt-4 min-h-0">
				<!-- LADO IZQUIERDO: Visualizador de la foto original -->
				<div class="lg:col-span-4 flex flex-col border rounded-lg overflow-hidden bg-muted/20">
					<div class="bg-muted px-3 py-2 text-xs font-semibold text-muted-foreground border-b flex items-center justify-between">
						<span>Comprobante Escaneado</span>
						<div class="flex items-center gap-1.5">
							<Button
								variant="outline"
								size="sm"
								class="h-7 px-2 text-[11px] gap-1 bg-background hover:bg-accent shadow-xs"
								disabled={isAnalyzing}
								onclick={() => rotateImageAndReanalyze(90)}
								title="Girar imagen 90° si salió de costado"
							>
								<RotateCwIcon class="h-3 w-3" />
								<span>Girar 90°</span>
							</Button>
							<Badge variant="outline" class="text-[10px] bg-background">Guardado en BD</Badge>
						</div>
					</div>
					<div class="flex-1 overflow-auto p-2 flex items-center justify-center bg-black/5">
						<img
							src={imageBase64}
							alt="Comprobante de compra"
							class="max-w-full max-h-[500px] object-contain rounded shadow-sm hover:scale-105 transition-transform origin-top-left cursor-zoom-in"
						/>
					</div>
				</div>

				<!-- LADO DERECHO: Detalle editable de compra & WAC -->
				<div class="lg:col-span-8 flex flex-col overflow-hidden">
					<div class="space-y-3 pb-3">
						<div class="max-w-md">
							<label for="modal-reference" class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
								Referencia / N° Factura / Proveedor
							</label>
							<Input
								id="modal-reference"
								bind:value={referenceValue}
								placeholder="Ej. Factura A 0001-0004929 - Quilmes"
								class="h-9 mt-1 text-sm font-medium"
							/>
						</div>
					</div>

					<!-- Alerta de conciliacion con el total de la factura -->
					{#if receiptTotal && Math.abs(totalCalculado - receiptTotal) > 5}
						<div class="mb-3 p-2.5 bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-300 rounded-md text-xs flex items-center justify-between gap-2">
							<div class="flex items-center gap-2">
								<AlertTriangleIcon class="h-4 w-4 text-amber-600 shrink-0" />
								<span>
									<strong>Atención:</strong> La suma calculada ({formatMoney(totalCalculado)}) difiere del total impreso en el comprobante ({formatMoney(receiptTotal)}). Podés ajustar cantidades o agregar los renglones faltantes con "+ Agregar Fila".
								</span>
							</div>
							<Badge variant="outline" class="border-amber-500/30 text-amber-800 dark:text-amber-300 shrink-0 font-mono text-[11px]">
								Dif: {formatMoney(receiptTotal - totalCalculado)}
							</Badge>
						</div>
					{:else if receiptTotal && items.length > 0}
						<div class="mb-3 p-2 bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 rounded-md text-xs flex items-center gap-2">
							<CheckCircle2Icon class="h-4 w-4 text-emerald-600 shrink-0" />
							<span>Total del comprobante ({formatMoney(receiptTotal)}) coincide con los renglones calculados.</span>
						</div>
					{/if}

					<!-- Tabla de Renglones -->
					<div class="flex-1 overflow-auto border rounded-md bg-card">
						<Table.Root>
							<Table.Header class="sticky top-0 bg-muted/80 backdrop-blur z-10">
								<Table.Row>
									<Table.Head class="w-[40%]">Producto Catálogo</Table.Head>
									<Table.Head class="w-[12%] text-right">Cantidad</Table.Head>
									<Table.Head class="w-[15%] text-right">Costo Unit. ($)</Table.Head>
									<Table.Head class="w-[15%] text-right">Subtotal ($)</Table.Head>
									<Table.Head class="w-[18%] text-center">Impacto WAC</Table.Head>
									<Table.Head class="w-[30px]"></Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each items as item, index}
									{@const wac = getWacProjection(item.productId, item.quantity, item.unitCost)}
									<Table.Row class={item.unmatched || !item.productId ? 'bg-amber-500/5' : ''}>
										<Table.Cell class="align-top py-2.5">
											<div class="space-y-1">
												<div class="flex items-center gap-1.5">
													<div class="flex-1">
														<EntityCombobox
															bind:value={item.productId}
															items={productItems}
															placeholder="Buscar en catálogo..."
															emptyText="No encontrado."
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
															class="h-8 px-2 text-xs text-primary shrink-0 gap-1"
															onclick={() => openQuickCreate(index)}
														>
															<PackagePlusIcon class="h-3 w-3" />
															<span>Crear</span>
														</Button>
													{/if}
												</div>

												<!-- Texto leído del ticket / Pack info -->
												<div class="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
													{#if item.packNote}
														<Badge variant="outline" class="text-[9px] px-1 py-0 h-4 bg-primary/10 text-primary border-primary/20">
															{item.packNote}
														</Badge>
													{/if}
													{#if item.rawName}
														<span class="truncate max-w-[200px]" title={item.rawName}>
															Leído: <em>"{item.rawName}"</em>
														</span>
													{/if}
													{#if item.unmatched}
														<span class="text-amber-600 font-medium">⚠️ Vincular producto</span>
													{/if}
												</div>
											</div>
										</Table.Cell>

										<!-- Cantidad -->
										<Table.Cell class="text-right align-top py-2.5">
											<Input
												type="number"
												min="1"
												step="1"
												class="text-right h-8"
												bind:value={item.quantity}
											/>
										</Table.Cell>

										<!-- Costo Unitario -->
										<Table.Cell class="text-right align-top py-2.5">
											<Input
												type="number"
												min="0"
												step="0.01"
												class="text-right h-8 font-mono"
												bind:value={item.unitCost}
											/>
										</Table.Cell>

										<!-- Subtotal -->
										<Table.Cell class="text-right align-top py-2.5 font-medium text-xs font-mono pt-4">
											{formatMoney((Number(item.quantity) || 0) * (Number(item.unitCost) || 0))}
										</Table.Cell>

										<!-- WAC en Tiempo Real -->
										<Table.Cell class="text-center align-top py-2.5 pt-3.5">
											{#if wac}
												<div class="flex flex-col items-center justify-center text-xs">
													<div class="flex items-center gap-1 font-mono text-[11px]">
														<span class="text-muted-foreground">${wac.wacActual}</span>
														<ArrowRightIcon class="h-3 w-3 text-muted-foreground" />
														<span class="font-bold text-foreground">${wac.nuevoWac}</span>
													</div>
													<div class="text-[10px] text-muted-foreground mt-0.5">
														Stock: {wac.stockActual} ➔ {wac.stockActual + (Number(item.quantity) || 0)}
													</div>
												</div>
											{:else}
												<span class="text-xs text-muted-foreground">-</span>
											{/if}
										</Table.Cell>

										<!-- Quitar renglón -->
										<Table.Cell class="text-center align-top py-2.5">
											<Button
												type="button"
												variant="ghost"
												size="icon"
												class="h-8 w-8 text-destructive hover:bg-destructive/10"
												onclick={() => removeItem(index)}
											>
												<TrashIcon class="h-3.5 w-3.5" />
											</Button>
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>

					<!-- Barra de totales y agregar ítem -->
					<div class="pt-3 flex items-center justify-between border-t mt-3">
						<Button type="button" variant="outline" size="sm" class="h-8 gap-1 text-xs" onclick={addItem}>
							<PlusIcon class="h-3.5 w-3.5" />
							Agregar Fila
						</Button>
						<div class="flex items-center gap-4">
							<span class="text-xs text-muted-foreground">
								Ítems: <strong>{items.length}</strong>
							</span>
							{#if receiptTotal}
								<span class="text-xs text-muted-foreground">
									Total Factura: <strong class="text-foreground font-mono">{formatMoney(receiptTotal)}</strong>
								</span>
							{/if}
							<div class="text-sm font-semibold">
								Total Calculado: 
								<span class="text-lg font-bold text-primary font-mono ml-1">
									{formatMoney(totalCalculado)}
								</span>
							</div>
						</div>
					</div>
				</div>
			</div>

			<Dialog.Footer class="mt-4 pt-3 border-t flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
				<div class="text-xs text-muted-foreground">
					{#if hasUnmatchedOrInvalid}
						<span class="text-amber-600 font-medium flex items-center gap-1">
							<AlertTriangleIcon class="h-3.5 w-3.5" />
							Asigná un producto del catálogo a todas las filas para poder confirmar.
						</span>
					{:else}
						<span class="text-emerald-600 font-medium flex items-center gap-1">
							<CheckCircle2Icon class="h-3.5 w-3.5" />
							Todos los renglones están validados y listos para ingresar.
						</span>
					{/if}
				</div>

				<div class="flex items-center gap-2">
					<Button variant="outline" onclick={() => (open = false)} disabled={isSubmitting}>
						Cancelar
					</Button>
					<Button
						disabled={hasUnmatchedOrInvalid || isSubmitting}
						onclick={handleConfirmPurchase}
						class="gap-1.5 font-semibold"
					>
						{#if isSubmitting}
							<Loader2Icon class="h-4 w-4 animate-spin" />
							<span>Guardando Compra...</span>
						{:else}
							<CheckCircle2Icon class="h-4 w-4" />
							<span>Confirmar e Ingresar al Inventario</span>
						{/if}
					</Button>
				</div>
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<!-- Diálogo rápido para crear producto al vuelo -->
<Dialog.Root bind:open={quickCreateOpen}>
	<Dialog.Content class="sm:max-w-[420px]">
		<Dialog.Header>
			<Dialog.Title class="flex items-center gap-2 text-base">
				<PackagePlusIcon class="h-4 w-4 text-primary" />
				<span>Crear Producto Rápido</span>
			</Dialog.Title>
			<Dialog.Description class="text-xs">
				Creá el producto en el catálogo y vincúlalo inmediatamente a este renglón.
			</Dialog.Description>
		</Dialog.Header>

		{#if quickCreateError}
			<div class="p-2 text-xs bg-destructive/10 text-destructive border border-destructive/20 rounded">
				{quickCreateError}
			</div>
		{/if}

		<div class="space-y-3 py-2">
			<div class="space-y-1">
				<label for="qc-modal-name" class="text-xs font-semibold">Nombre del Producto *</label>
				<Input
					id="qc-modal-name"
					bind:value={quickCreateName}
					placeholder="Ej. Cerveza Corona 710cc"
					class="h-8 text-sm"
				/>
			</div>

			<div class="space-y-1">
				<label for="qc-modal-cat" class="text-xs font-semibold">Categoría *</label>
				<select
					id="qc-modal-cat"
					bind:value={quickCreateCategoryId}
					class="w-full h-8 rounded-md border border-input bg-background px-3 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
				>
					{#each (categories || []) as cat}
						<option value={cat.id}>{cat.name}</option>
					{/each}
				</select>
			</div>

			<div class="space-y-1">
				<label for="qc-modal-sku" class="text-xs font-semibold">Código / SKU (opcional)</label>
				<Input
					id="qc-modal-sku"
					bind:value={quickCreateSku}
					placeholder="Ej. CORONA-710"
					class="h-8 text-sm"
				/>
			</div>
		</div>

		<Dialog.Footer class="gap-2 sm:gap-0">
			<Button
				variant="outline"
				size="sm"
				type="button"
				disabled={isCreatingProduct}
				onclick={() => (quickCreateOpen = false)}
			>
				Cancelar
			</Button>
			<Button
				size="sm"
				type="button"
				disabled={isCreatingProduct}
				onclick={submitQuickCreate}
				class="gap-1.5"
			>
				{#if isCreatingProduct}
					<Loader2Icon class="h-3.5 w-3.5 animate-spin" />
					<span>Guardando...</span>
				{:else}
					<CheckCircle2Icon class="h-3.5 w-3.5" />
					<span>Crear y Vincular</span>
				{/if}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
