<script lang="ts">
	import * as Form from "$lib/components/ui/form/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { offerSchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import EntityCombobox, { toProductItems } from "$lib/components/entity-combobox.svelte";

	import type { z } from "zod";

	type ComboRow = { product: { id: string; name: string }; quantity: number };
	type ScaleRow = { product: { id: string; name: string }; quantity: number; totalPrice: number };

	let { data, form: pageForm } = $props();

	const productItems = $derived(toProductItems(data.products));

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof offerSchema>>(data.form as any, {
		// @ts-expect-error Zod version mismatch
		validators: zodClient(offerSchema)
	});

	const { form: formData, enhance } = form;

	let comboItems = $state<ComboRow[]>([]);
	let scales = $state<ScaleRow[]>([]);
	let selectedProductId = $state("");
	let selectedQuantity = $state(1);
	let selectedScalePrice = $state(0);

	const isQtyBreak = $derived($formData.type === "QTY_BREAK");
	const itemsJson = $derived(
		isQtyBreak
			? JSON.stringify(
					scales.map((s) => ({
						productId: s.product.id,
						quantity: s.quantity,
						totalPrice: s.totalPrice
					}))
				)
			: JSON.stringify(comboItems.map((i) => ({ productId: i.product.id, quantity: i.quantity })))
	);

	$effect(() => {
		$formData.itemsJson = itemsJson;
	});

	function findProduct(id: string) {
		return data.products.find((p: { id: string }) => p.id === id);
	}

	function addScale() {
		if (!selectedProductId || selectedQuantity <= 0) return;
		const prod = findProduct(selectedProductId);
		if (!prod) return;

		const existing = scales.find(
			(s) => s.product.id === prod.id && s.quantity === selectedQuantity
		);
		if (existing) {
			existing.totalPrice = selectedScalePrice;
		} else {
			scales.push({
				product: prod,
				quantity: selectedQuantity,
				totalPrice: selectedScalePrice
			});
		}

		selectedProductId = "";
		selectedQuantity = 1;
		selectedScalePrice = 0;
	}

	function addComboItem() {
		if (!selectedProductId || selectedQuantity <= 0) return;
		const prod = findProduct(selectedProductId);
		if (!prod) return;

		const existing = comboItems.find((i) => i.product.id === prod.id);
		if (existing) {
			existing.quantity += selectedQuantity;
		} else {
			comboItems.push({ product: prod, quantity: selectedQuantity });
		}

		selectedProductId = "";
		selectedQuantity = 1;
	}

	function removeScale(index: number) {
		scales = scales.filter((_, i) => i !== index);
	}

	function removeComboItem(productId: string) {
		comboItems = comboItems.filter((i) => i.product.id !== productId);
	}

	function formatMoney(value: number): string {
		return (
			"$" +
			Number(value).toLocaleString("es-AR", {
				minimumFractionDigits: 2,
				maximumFractionDigits: 2
			})
		);
	}

	const canSubmit = $derived(isQtyBreak ? scales.length > 0 : comboItems.length > 0);
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/catalogo/ofertas">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Nueva Oferta</h2>
		<p class="text-muted-foreground">
			Cantidad especial (varias escalas del mismo producto) o combo de productos a precio fijo.
		</p>
	</div>
</div>

<div class="max-w-3xl">
	<form method="POST" use:enhance class="space-y-6">
		{#if (pageForm as any)?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{(pageForm as any).error}
			</div>
		{/if}

		<input type="hidden" name="itemsJson" value={itemsJson} />

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4 {isQtyBreak ? '' : 'lg:grid-cols-3'}">
				<Form.Field {form} name="name">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Nombre {isQtyBreak ? "" : "*"}</Form.Label>
							<Input
								{...props}
								bind:value={$formData.name}
								placeholder={isQtyBreak
									? "Vacío = nombre del producto + cantidad"
									: "Ej. Combo fernet + coca"}
							/>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="type">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Tipo *</Form.Label>
							<select
								class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
								{...props}
								bind:value={$formData.type}
							>
								<option value="QTY_BREAK">Cantidad (escalas 3x / 6x / 12x)</option>
								<option value="COMBO">Combo (varios productos)</option>
							</select>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				{#if !isQtyBreak}
					<Form.Field {form} name="totalPrice">
						<Form.Control>
							{#snippet children({ props })}
								<Form.Label>Precio Total ($) *</Form.Label>
								<Input
									type="number"
									step="0.01"
									{...props}
									bind:value={$formData.totalPrice}
									placeholder="Ej. 3000"
								/>
							{/snippet}
						</Form.Control>
						<Form.FieldErrors />
					</Form.Field>
				{/if}
			</div>
		</div>

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<h3 class="text-lg font-semibold">
				{isQtyBreak ? "Escalas de cantidad" : "Productos del combo"}
			</h3>
			<p class="text-sm text-muted-foreground">
				{#if isQtyBreak}
					Mismo producto, distintas cantidades y precios. Cada escala se guarda como oferta aparte
					(ej. 3 x $18.000 y 6 x $34.000).
				{:else}
					Agregá cada producto distinto con su cantidad. El precio total de arriba aplica al combo
					completo.
				{/if}
			</p>
			<div class="flex items-end gap-2 flex-wrap">
				<div class="flex-1 min-w-48 space-y-1">
					<label for="offer-product" class="text-sm font-medium">Producto</label>
					<EntityCombobox
						id="offer-product"
						bind:value={selectedProductId}
						items={productItems}
						placeholder="Escribí SKU o nombre..."
						emptyText="No se encontró el producto."
					/>
				</div>
				<div class="w-24 space-y-1">
					<label for="offer-qty" class="text-sm font-medium">Cant.</label>
					<Input id="offer-qty" type="number" bind:value={selectedQuantity} min="1" />
				</div>
				{#if isQtyBreak}
					<div class="w-32 space-y-1">
						<label for="offer-scale-price" class="text-sm font-medium">Precio total ($)</label>
						<Input
							id="offer-scale-price"
							type="number"
							step="0.01"
							bind:value={selectedScalePrice}
							min="0"
						/>
					</div>
					<Button type="button" onclick={addScale} disabled={!selectedProductId}>
						<PlusIcon class="h-4 w-4 mr-2" /> Agregar escala
					</Button>
				{:else}
					<Button type="button" onclick={addComboItem} disabled={!selectedProductId}>
						<PlusIcon class="h-4 w-4 mr-2" /> Agregar
					</Button>
				{/if}
			</div>

			<div class="rounded-md border">
				<Table.Root>
					<Table.Body>
						{#if isQtyBreak}
							{#each scales as scale, index (`${scale.product.id}-${scale.quantity}`)}
								<Table.Row>
									<Table.Cell class="py-2 font-medium">{scale.product.name}</Table.Cell>
									<Table.Cell class="py-2 text-right">x{scale.quantity}</Table.Cell>
									<Table.Cell class="py-2 text-right font-medium">
										{formatMoney(scale.totalPrice)}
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
										Sin escalas. Agregá 3x, 6x, 12x del mismo producto.
									</Table.Cell>
								</Table.Row>
							{/each}
						{:else}
							{#each comboItems as item (item.product.id)}
								<Table.Row>
									<Table.Cell class="py-2 font-medium">{item.product.name}</Table.Cell>
									<Table.Cell class="py-2 text-right">x{item.quantity}</Table.Cell>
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
									<Table.Cell colspan={3} class="h-16 text-center text-muted-foreground">
										Sin productos agregados
									</Table.Cell>
								</Table.Row>
							{/each}
						{/if}
					</Table.Body>
				</Table.Root>
			</div>
			<Form.Field {form} name="itemsJson">
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/catalogo/ofertas">Cancelar</Button>
			<Form.Button disabled={!canSubmit}>Crear Oferta</Form.Button>
		</div>
	</form>
</div>
