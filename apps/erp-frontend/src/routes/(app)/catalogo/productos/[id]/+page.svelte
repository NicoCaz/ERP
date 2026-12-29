<script lang="ts">
	import ConfirmDialog from "$lib/components/confirm-dialog.svelte";
	import { enhance } from "$app/forms";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import ProductFields from "$lib/components/product-fields.svelte";
	import FieldError, { invalid } from "$lib/components/field-error.svelte";
	import { createSkuChecker } from "$lib/sku-lookup.svelte";
	import { formatMoney } from "$lib/format-price";
	import { round2 } from "$lib/utils";
	import type { SubmitFunction } from "@sveltejs/kit";
	import type { ActionData, PageData } from "./$types";

	// `ondone` llega cuando la página vive en el modal de la lista: ahí un guardado
	// no sigue el redirect, refresca la lista y cierra.
	let { data, form, ondone }: { data: PageData; form: ActionData; ondone?: () => void } = $props();
	let submitting = $state(false);
	let confirmDeactivate = $state(false);
	let toggleForm: HTMLFormElement;
	const submit: SubmitFunction = ({ cancel }) => {
		if (submitting) return cancel();
		submitting = true;
		return async ({ result, update }) => {
			try {
				if (ondone && result.type === "redirect") ondone();
				else await update();
			} finally {
				submitting = false;
			}
		};
	};

	const values = $derived(form?.values ?? data.values);
	// Never undefined: ProductFields declares $bindable fallbacks for both fields.
	let price = $derived(values.price ?? "");
	let costPrice = $derived(values.costPrice ?? "");
	const skuCheck = createSkuChecker(() => data.product.id);

	const currentStock = $derived(
		form && 'currentStock' in form && typeof form.currentStock === 'number' ? form.currentStock : data.currentStock
	);
	let quantity = $derived(form?.stockValues?.quantity ?? currentStock);
	const stockDelta = $derived(Number(quantity) - currentStock);

	let marginInput = $state(30);
	const costNum = $derived(Number(costPrice ?? 0));
	// margin on sale price: >= 100 would divide by zero or go negative
	const marginValid = $derived(marginInput != null && marginInput >= 0 && marginInput < 100);
	const suggestedPrice = $derived(costNum > 0 && marginValid ? costNum / (1 - marginInput / 100) : null);
	// Enter in the calculator must not submit the product form
	const noSubmit = (e: KeyboardEvent) => e.key === "Enter" && e.preventDefault();
</script>

<PageHeader
	title="Editar Producto"
	description="Actualizá los datos de {data.product.name} en el catálogo."
	back={ondone ? undefined : "/catalogo/productos"}
>
	<form method="POST" bind:this={toggleForm} action="?/toggleActive" use:enhance={submit}>
		<Button type={data.product.isActive ? "button" : "submit"} disabled={submitting}
			onclick={() => { if (data.product.isActive) confirmDeactivate = true; }}
			variant={data.product.isActive ? "destructive" : "default"}>
			{data.product.isActive ? 'Desactivar' : 'Activar'}
		</Button>
	</form>
</PageHeader>

<div class="max-w-2xl">
	<form method="POST" action="?/save" use:enhance={submit} class="space-y-6">
		{#if form?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{form.error}
			</div>
		{/if}

		<ProductFields
			{values}
			errors={form?.errors}
			categories={data.categories}
			{skuCheck}
			bind:price
			bind:costPrice
			updatedAt={data.updatedAt}
		/>

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<h3 class="text-lg font-semibold">Calculadora de Precio por Margen</h3>
			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
				<div class="space-y-1">
					<p class="text-sm font-medium">Costo base</p>
					<p class="text-sm text-muted-foreground h-8 flex items-center">
						{costNum > 0 ? formatMoney(costNum) : "Cargá el Costo Unitario ($) arriba"}
					</p>
				</div>
				<div class="space-y-1">
					<label for="margin-input" class="text-sm font-medium">Margen sobre venta (%)</label>
					<Input id="margin-input" type="number" step="0.1" bind:value={marginInput} placeholder="30" onkeydown={noSubmit} />
				</div>
			</div>
			{#if !marginValid}
				<p class="text-sm text-destructive">El margen debe ser de 0 a menos de 100%.</p>
			{/if}
			{#if suggestedPrice !== null}
				<div class="flex items-center gap-4 p-3 rounded-md bg-muted">
					<span class="text-sm">Precio sugerido: <strong>{formatMoney(suggestedPrice)}</strong></span>
					<Button type="button" size="sm" onclick={() => (price = round2(suggestedPrice ?? 0))}>Aplicar como precio Local</Button>
				</div>
			{/if}
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href={ondone ? undefined : "/catalogo/productos"} onclick={ondone}>Cancelar</Button>
			<Button type="submit" disabled={submitting || !!skuCheck.conflict}>Guardar Cambios</Button>
		</div>
	</form>

	{#if data.product.isStockManaged}
		<form method="POST" action="?/adjustStock" use:enhance={submit} class="border rounded-md p-6 space-y-4 bg-card mt-6">
			<input type="hidden" name="expectedStock" value={currentStock} />
			<h3 class="text-lg font-semibold">Stock</h3>
			<p class="text-sm text-muted-foreground">
				Stock actual: <strong>{currentStock}</strong> {data.product.unitLabel}
				{#if data.product.minStock > 0}
					· mínimo {data.product.minStock}
				{/if}
			</p>

			{#if form?.stockError}
				<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
					{form.stockError}
				</div>
			{/if}

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
				<div class="space-y-2">
					<Label for="quantity">Nueva cantidad *</Label>
					<Input id="quantity" name="quantity" type="number" step="1" bind:value={quantity} {...invalid(form?.stockErrors, "quantity")} />
					<p class="text-[0.8rem] text-muted-foreground mt-1">
						{#if stockDelta === 0}
							Sin cambio respecto al stock actual
						{:else if stockDelta > 0}
							Ingreso de {stockDelta} unidades
						{:else}
							Egreso de {Math.abs(stockDelta)} unidades
						{/if}
					</p>
					<FieldError errors={form?.stockErrors} name="quantity" />
				</div>
			</div>

			<div class="space-y-2">
				<Label for="reference">Motivo del ajuste *</Label>
				<Input
					id="reference"
					name="reference"
					value={form?.stockValues?.reference ?? ""}
					placeholder="Ej. merma, conteo físico, rotura"
					required
					{...invalid(form?.stockErrors, "reference")}
				/>
				<FieldError errors={form?.stockErrors} name="reference" />
			</div>

			<div class="flex justify-end">
				<Button type="submit" disabled={submitting || stockDelta === 0}>Guardar stock</Button>
			</div>
		</form>
	{:else}
		<div class="border rounded-md p-6 bg-card mt-6">
			<h3 class="text-lg font-semibold">Stock</h3>
			<p class="text-sm text-muted-foreground mt-1">Este producto no maneja stock.</p>
		</div>
	{/if}
</div>

<ConfirmDialog open={confirmDeactivate} title="¿Desactivar producto?"
	description={data.product.name} confirmLabel="Desactivar"
	oncancel={() => (confirmDeactivate = false)}
	onconfirm={() => { confirmDeactivate = false; toggleForm.requestSubmit(); }} />
