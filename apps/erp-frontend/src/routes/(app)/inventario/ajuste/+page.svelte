<script lang="ts">
	import { enhance } from "$app/forms";
	import { SubmitKey } from "$lib/submit-key";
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
	const originalAvgCost = $derived.by(() => {
		const product = data.products.find((p) => p.id === productId);
		return product ? Number(product.inventory?.avgCost ?? 0) : undefined;
	});
	let avgCost = $derived(originalAvgCost);
	let direction = $derived(form?.values?.direction ?? "OUT");
	let submitting = $state(false);
	const submitKey = new SubmitKey();
</script>

<PageHeader
	title="Roturas y ajustes"
	description="Registrá roturas, vencidos o faltantes, o corregí un costo mal cargado. Para contar mercadería usá Contar Stock."
	back="/inventario"
/>

<div class="max-w-xl">
	<form
		method="POST"
		use:enhance={({ cancel, formData }) => {
			if (submitting) return cancel();
			submitKey.attach(formData);
			submitting = true;
			return async ({ result, update }) => {
				submitKey.settle(result);
				await update();
				submitting = false;
			};
		}}
		class="space-y-6">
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

			<div class="grid grid-cols-2 gap-4">
				<div class="space-y-2">
					<Label for="direction">Tipo *</Label>
					<select
						id="direction"
						name="direction"
						class="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
						bind:value={direction}
						{...invalid(form?.errors, "direction")}
					>
						<option value="OUT">Egreso (resta stock)</option>
						<option value="IN">Ingreso (suma stock)</option>
						<option value="COST">Solo corregir el costo</option>
					</select>
					<FieldError errors={form?.errors} name="direction" />
				</div>
				{#if direction !== "COST"}
					<div class="space-y-2">
						<Label for="quantity">Cantidad *</Label>
						<Input id="quantity" name="quantity" type="number" min="1" step="1" value={form?.values?.quantity ?? ""} placeholder="Ej: 5" required {...invalid(form?.errors, "quantity")} />
						<FieldError errors={form?.errors} name="quantity" />
					</div>
				{/if}
			</div>

			<div class="space-y-2">
				<div class="space-y-1">
					<Label for="avgCost">Costo Promedio (WAC) ($)</Label>
					<p class="text-muted-foreground text-xs">
						Modificá este valor si deseás corregir el costo promedio ponderado actual del producto.
					</p>
				</div>
				<!-- Only submitted when edited: an untouched field must not trigger a cost correction. -->
				<Input id="avgCost" name={avgCost !== originalAvgCost ? "avgCost" : undefined} type="number" step="0.01" bind:value={avgCost} placeholder="Ej: 1200.00" {...invalid(form?.errors, "avgCost")} />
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
			<Button type="submit" disabled={submitting}>{submitting ? "Procesando..." : "Procesar Ajuste"}</Button>
		</div>
	</form>
</div>
