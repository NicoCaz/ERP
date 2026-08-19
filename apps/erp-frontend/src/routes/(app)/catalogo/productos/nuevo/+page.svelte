<script lang="ts">
	import * as Form from "$lib/components/ui/form/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import SkuConflictNotice from "$lib/components/sku-conflict-notice.svelte";
	import { createSkuChecker } from "$lib/sku-lookup.svelte";
	import { productSchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";

	import type { z } from "zod";

	let { data, form: pageForm } = $props();

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof productSchema>>(data.form as any, {
		// @ts-expect-error Zod version mismatch
		validators: zodClient(productSchema)
	});

	const { form: formData, enhance } = form;
	const skuCheck = createSkuChecker();
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/catalogo/productos">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Nuevo Producto</h2>
		<p class="text-muted-foreground">Da de alta un nuevo producto en el catálogo.</p>
	</div>
</div>

<div class="max-w-2xl">
	<form method="POST" use:enhance class="space-y-6">
		{#if (pageForm as any)?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{(pageForm as any).error}
			</div>
		{/if}

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<div class="grid grid-cols-2 gap-4">
				<Form.Field {form} name="sku">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Código (SKU / EAN)</Form.Label>
							<Input
								{...props}
								bind:value={$formData.sku}
								placeholder="Ej. 7790895000430"
								class="font-mono uppercase"
								aria-busy={skuCheck.checking}
								oninput={() => skuCheck.schedule($formData.sku)}
							/>
							<Form.Description>Opcional. Dejalo vacío en líneas genéricas (ej. "SKYY SABORIZADOS").</Form.Description>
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
								<option value="" disabled selected>Seleccione una categoría...</option>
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
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="wholesalePrice">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Precio Mayorista ($)</Form.Label>
							<Input type="number" step="0.01" {...props} bind:value={$formData.wholesalePrice} placeholder="Ej. 1200.00" />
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

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/catalogo/productos">Cancelar</Button>
			<Form.Button disabled={!!skuCheck.conflict}>Crear Producto</Form.Button>
		</div>
	</form>
</div>
