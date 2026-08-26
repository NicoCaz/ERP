<script lang="ts">
	import * as Form from "$lib/components/ui/form/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { productSchema } from "../nuevo/schema";
	import { productStockAdjustSchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import { formatPriceUpdated } from "$lib/format-price";
	import SkuConflictNotice from "$lib/components/sku-conflict-notice.svelte";
	import { createSkuChecker } from "$lib/sku-lookup.svelte";

	import type { z } from "zod";

	let { data, form: pageForm } = $props();

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof productSchema>>(data.form as any, {
		id: 'product',
		// @ts-expect-error Zod version mismatch
		validators: zodClient(productSchema)
	});

	const { form: formData, enhance } = form;
	const skuCheck = createSkuChecker(() => data.product.id);

	// svelte-ignore state_referenced_locally
	const stockForm = superForm<z.infer<typeof productStockAdjustSchema>>(data.stockForm as any, {
		id: 'stock',
		// @ts-expect-error Zod version mismatch
		validators: zodClient(productStockAdjustSchema)
	});
	const { form: stockFormData, enhance: stockEnhance } = stockForm;

	const stockDelta = $derived($stockFormData.quantity - data.currentStock);

	let costInput = $state(0);
	let marginInput = $state(30);
	let suggestedPrice = $state<number | null>(null);

	function calculatePrice() {
		if (costInput > 0 && marginInput >= 0) {
			suggestedPrice = costInput / (1 - marginInput / 100);
		}
	}

	function applyAsLocalPrice() {
		if (suggestedPrice !== null) {
			$formData.price = Math.round(suggestedPrice * 100) / 100;
		}
	}
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/catalogo/productos">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div class="flex-1">
		<h2 class="text-3xl font-bold tracking-tight">Editar Producto</h2>
		<p class="text-muted-foreground">Actualizá los datos de {data.product.name} en el catálogo.</p>
	</div>
	<form method="POST" action="?/toggleActive">
		<Button type="submit" variant={data.product.isActive ? "destructive" : "default"}>
			{data.product.isActive ? 'Desactivar' : 'Activar'}
		</Button>
	</form>
</div>

<div class="max-w-2xl">
	<form method="POST" action="?/save" use:enhance class="space-y-6">
		{#if (pageForm as any)?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{(pageForm as any).error}
			</div>
		{/if}

		{#if $formData.imageUrl}
			<div class="border rounded-md p-4 bg-card">
				<p class="text-sm font-medium mb-2">Vista previa de imagen</p>
				<img src={$formData.imageUrl} alt={$formData.name} class="h-32 w-32 rounded-md object-cover" />
			</div>
		{/if}

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<div class="grid grid-cols-2 gap-4">
				<Form.Field {form} name="sku">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Código (SKU)</Form.Label>
							<Input
								{...props}
								bind:value={$formData.sku}
								placeholder="Ej. 7790895000430"
								class="font-mono uppercase"
								aria-busy={skuCheck.checking}
								oninput={() => skuCheck.schedule($formData.sku)}
							/>
							<p class="text-[0.8rem] text-muted-foreground mt-1">Único. Si está mal cargado, corregilo acá.</p>
							{#if skuCheck.conflict}
								<div class="mt-2">
									<SkuConflictNotice conflict={skuCheck.conflict} />
								</div>
							{/if}
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="name">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Nombre Comercial *</Form.Label>
							<Input {...props} bind:value={$formData.name} placeholder="Ej. Coca-Cola 2L" />
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<div class="grid grid-cols-2 gap-4">
				<Form.Field {form} name="categoryId">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Categoría *</Form.Label>
							<select 
								class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
								{...props} 
								bind:value={$formData.categoryId}
							>
								<option value="" disabled>Seleccione una categoría...</option>
								{#each data.categories as category}
									<option value={category.id}>{category.name}</option>
								{/each}
							</select>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="unitLabel">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Unidad de Medida *</Form.Label>
							<Input {...props} bind:value={$formData.unitLabel} placeholder="Ej. unidad, caja, kg" />
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<div class="grid grid-cols-2 gap-4">
				<Form.Field {form} name="price">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Precio Minorista ($) *</Form.Label>
							<Input type="number" step="0.01" {...props} bind:value={$formData.price} placeholder="Ej. 1500.00" />
							<p class="text-[0.8rem] text-muted-foreground mt-1">
								{#if data.retailPriceUpdatedAt}
									Última modificación: {formatPriceUpdated(data.retailPriceUpdatedAt)}
								{:else}
									Sin fecha — precio minorista nunca cargado
								{/if}
							</p>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="wholesalePrice">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Precio Mayorista ($)</Form.Label>
							<Input type="number" step="0.01" {...props} bind:value={$formData.wholesalePrice} placeholder="Ej. 1200.00" />
							<p class="text-[0.8rem] text-muted-foreground mt-1">
								{#if data.wholesalePriceUpdatedAt}
									Última modificación: {formatPriceUpdated(data.wholesalePriceUpdatedAt)}
								{:else}
									Sin fecha — precio mayorista nunca cargado
								{/if}
							</p>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<div class="grid grid-cols-2 gap-4">
				<Form.Field {form} name="minStock">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Stock Mínimo</Form.Label>
							<Input type="number" step="1" {...props} bind:value={$formData.minStock} placeholder="0" />
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<Form.Field {form} name="imageUrl">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>URL de Imagen</Form.Label>
						<Input {...props} bind:value={$formData.imageUrl} placeholder="https://ejemplo.com/imagen.jpg" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<h3 class="text-lg font-semibold">Calculadora de Precio por Margen</h3>
			<div class="grid grid-cols-3 gap-4 items-end">
				<div class="space-y-1">
					<label for="cost-input" class="text-sm font-medium">Costo ($)</label>
					<Input id="cost-input" type="number" step="0.01" bind:value={costInput} placeholder="0.00" />
				</div>
				<div class="space-y-1">
					<label for="margin-input" class="text-sm font-medium">Margen (%)</label>
					<Input id="margin-input" type="number" step="0.1" bind:value={marginInput} placeholder="30" />
				</div>
				<Button type="button" variant="secondary" onclick={calculatePrice}>Calcular</Button>
			</div>
			{#if suggestedPrice !== null}
				<div class="flex items-center gap-4 p-3 rounded-md bg-muted">
					<span class="text-sm">Precio sugerido: <strong>${suggestedPrice.toFixed(2)}</strong></span>
					<Button type="button" size="sm" onclick={applyAsLocalPrice}>Aplicar como precio Local</Button>
				</div>
			{/if}
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/catalogo/productos">Cancelar</Button>
			<Form.Button disabled={!!skuCheck.conflict}>Guardar Cambios</Form.Button>
		</div>
	</form>

	{#if data.product.isStockManaged}
		<form method="POST" action="?/adjustStock" use:stockEnhance class="border rounded-md p-6 space-y-4 bg-card mt-6">
			<h3 class="text-lg font-semibold">Stock</h3>
			<p class="text-sm text-muted-foreground">
				Stock actual: <strong>{data.currentStock}</strong> {data.product.unitLabel}
				{#if data.product.minStock > 0}
					· mínimo {data.product.minStock}
				{/if}
			</p>

			{#if (pageForm as any)?.stockError}
				<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
					{(pageForm as any).stockError}
				</div>
			{/if}

			<div class="grid grid-cols-2 gap-4">
				<Form.Field form={stockForm} name="quantity">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Nueva cantidad *</Form.Label>
							<Input type="number" step="1" {...props} bind:value={$stockFormData.quantity} />
							<p class="text-[0.8rem] text-muted-foreground mt-1">
								{#if stockDelta === 0}
									Sin cambio respecto al stock actual
								{:else if stockDelta > 0}
									Ingreso de {stockDelta} unidades
								{:else}
									Egreso de {Math.abs(stockDelta)} unidades
								{/if}
							</p>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<Form.Field form={stockForm} name="reference">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Motivo del ajuste *</Form.Label>
						<Input
							{...props}
							bind:value={$stockFormData.reference}
							placeholder="Ej. merma, conteo físico, rotura"
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<div class="flex justify-end">
				<Button type="submit" disabled={stockDelta === 0}>Guardar stock</Button>
			</div>
		</form>
	{:else}
		<div class="border rounded-md p-6 bg-card mt-6">
			<h3 class="text-lg font-semibold">Stock</h3>
			<p class="text-sm text-muted-foreground mt-1">Este producto no maneja stock.</p>
		</div>
	{/if}
</div>
