<script lang="ts">
	import type { SkuConflict } from '$lib/sku-lookup.svelte';

	let { conflict }: { conflict: SkuConflict } = $props();
</script>

<div
	class="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
	role="alert"
>
	<p>
		Este código ya está cargado como
		<strong>{conflict.name}</strong>
		{#if !conflict.isActive}
			(desactivado)
		{/if}.
	</p>
	<a
		class="mt-1 inline-block font-medium underline underline-offset-2"
		href="/catalogo/productos/{conflict.id}"
	>
		Abrir ficha
	</a>
</div>
