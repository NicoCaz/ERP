<script lang="ts">
	import { enhance } from "$app/forms";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import EntityCombobox, { toProductItems } from "$lib/components/entity-combobox.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import FieldError, { invalid } from "$lib/components/field-error.svelte";

	let { data, form } = $props();

	const productItems = $derived(toProductItems(data.products));

	let productId = $state("");
	// Al elegir producto se precarga su costo promedio actual; se puede pisar a mano.
	let avgCost = $derived.by(() => {
		const product = data.products.find((p) => p.id === productId);
		return product ? Number(product.inventory?.avgCost ?? 0) : undefined;
	});
</script>

<PageHeader
	title="Ajuste de Stock Manual"
	description="Registrá entradas o salidas excepcionales (roturas, mermas, conteo físico)."
	back="/inventario"
/>

<div class="max-w-xl">
	<form method="POST" use:enhance class="space-y-6">
		{#if form?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{form.error}
			</div>
		{/if}

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<div class="space-y-2">
				<Label for="productId">Producto *</Label>
				<EntityCombobox
					id="productId"
					name="productId"
					bind:value={productId}
					items={productItems}
					placeholder="Escribí SKU o nombre..."
					emptyText="No se encontró el producto."
					required
					{...invalid(form?.errors, "productId")}
				/>
				<FieldError errors={form?.errors} name="productId" />
			</div>

			<div class="space-y-2">
				<div class="space-y-1">
					<Label for="quantity">Cantidad *</Label>
					<p class="text-muted-foreground text-xs">Usá valores positivos para ingresos y negativos para egresos.</p>
				</div>
				<Input id="quantity" name="quantity" type="number" value={form?.values?.quantity ?? ""} placeholder="Ej: -5" required {...invalid(form?.errors, "quantity")} />
				<FieldError errors={form?.errors} name="quantity" />
			</div>

			<div class="space-y-2">
				<div class="space-y-1">
					<Label for="avgCost">Costo Promedio (WAC) ($)</Label>
					<p class="text-muted-foreground text-xs">
						Modificá este valor si deseás corregir el costo promedio ponderado actual del producto.
					</p>
				</div>
				<Input id="avgCost" name="avgCost" type="number" step="0.01" bind:value={avgCost} placeholder="Ej: 1200.00" {...invalid(form?.errors, "avgCost")} />
				<FieldError errors={form?.errors} name="avgCost" />
			</div>

			<div class="space-y-2">
				<Label for="reference">Motivo / Referencia *</Label>
				<Input id="reference" name="reference" value={form?.values?.reference ?? ""} placeholder="Ej: Mercadería vencida lote 123" required {...invalid(form?.errors, "reference")} />
				<FieldError errors={form?.errors} name="reference" />
			</div>
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/inventario">Cancelar</Button>
			<Button type="submit">Procesar Ajuste</Button>
		</div>
	</form>
</div>
