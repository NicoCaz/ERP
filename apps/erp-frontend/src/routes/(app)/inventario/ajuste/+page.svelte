<script lang="ts">
	import * as Form from "$lib/components/ui/form/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { adjustStockSchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import EntityCombobox, { toProductItems } from "$lib/components/entity-combobox.svelte";

	import type { z } from "zod";

	let { data, form: pageForm } = $props();

	const productItems = $derived(toProductItems(data.products));

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof adjustStockSchema>>(data.form as any, {
		// @ts-expect-error Zod version mismatch
		validators: zodClient(adjustStockSchema)
	});

	const { form: formData, enhance } = form;

	let lastProductId = $state("");

	$effect(() => {
		if ($formData.productId && $formData.productId !== lastProductId) {
			lastProductId = $formData.productId;
			const selectedProd = data.products.find((p: any) => p.id === $formData.productId);
			if (selectedProd) {
				$formData.avgCost = selectedProd.inventory ? Number(selectedProd.inventory.avgCost) : 0;
			} else {
				$formData.avgCost = 0;
			}
		}
	});
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/inventario">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Ajuste de Stock Manual</h2>
		<p class="text-muted-foreground">Registrá entradas o salidas excepcionales (roturas, mermas, conteo físico).</p>
	</div>
</div>

<div class="max-w-xl">
	<form method="POST" use:enhance class="space-y-6">
		{#if (pageForm as any)?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{(pageForm as any).error}
			</div>
		{/if}

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<Form.Field {form} name="productId">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Producto *</Form.Label>
						<EntityCombobox
							{...props}
							bind:value={$formData.productId}
							items={productItems}
							placeholder="Escribí SKU o nombre..."
							emptyText="No se encontró el producto."
						/>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="quantity">
				<Form.Control>
					{#snippet children({ props })}
						<div class="space-y-1">
							<Form.Label>Cantidad *</Form.Label>
							<Form.Description class="text-xs">
								Usá valores positivos para ingresos y negativos para egresos.
							</Form.Description>
						</div>
						<Input type="number" {...props} bind:value={$formData.quantity} placeholder="Ej: -5" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="avgCost">
				<Form.Control>
					{#snippet children({ props })}
						<div class="space-y-1">
							<Form.Label>Costo Promedio (WAC) ($)</Form.Label>
							<Form.Description class="text-xs">
								Modificá este valor si deseás corregir el costo promedio ponderado actual del producto.
							</Form.Description>
						</div>
						<Input type="number" step="0.01" {...props} bind:value={$formData.avgCost} placeholder="Ej: 1200.00" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="reference">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Motivo / Referencia *</Form.Label>
						<Input {...props} bind:value={$formData.reference} placeholder="Ej: Mercadería vencida lote 123" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/inventario">Cancelar</Button>
			<Form.Button>Procesar Ajuste</Form.Button>
		</div>
	</form>
</div>
