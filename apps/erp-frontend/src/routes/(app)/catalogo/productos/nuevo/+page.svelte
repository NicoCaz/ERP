<script lang="ts">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from "$app/forms";
	import { Button } from "$lib/components/ui/button/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import ProductFields from "$lib/components/product-fields.svelte";
	import { createSkuChecker } from "$lib/sku-lookup.svelte";

	let { data, form } = $props();

	const skuCheck = createSkuChecker();

	let submitting = $state(false);
	const submit: SubmitFunction = ({ cancel }) => {
		if (submitting) return cancel();
		submitting = true;
		return async ({ update }) => {
			try {
				await update();
			} finally {
				submitting = false;
			}
		};
	};
</script>

<PageHeader title="Nuevo Producto" description="Da de alta un nuevo producto en el catálogo." back="/catalogo/productos" />

<div class="max-w-2xl">
	<form method="POST" use:enhance={submit} class="space-y-6">
		{#if form?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{form.error}
			</div>
		{/if}

		<ProductFields values={form?.values ?? {}} errors={form?.errors} categories={data.categories} {skuCheck} />

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/catalogo/productos">Cancelar</Button>
			<Button type="submit" disabled={submitting || !!skuCheck.conflict}>Crear Producto</Button>
		</div>
	</form>
</div>
