<script lang="ts">
	import SearchIcon from "@lucide/svelte/icons/search";
	import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
	import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
	import type { ItemSort } from "$lib/table-sort";

	// Search and sort bar for a list being built (order or purchase lines). Only changes the view:
	// pair it with viewItems(). Clicking the active sort flips its direction.
	let {
		query = $bindable(""),
		sort = $bindable<ItemSort>("added"),
		dir = $bindable<"asc" | "desc">("asc"),
		placeholder = "Buscar en el pedido..."
	}: { query?: string; sort?: ItemSort; dir?: "asc" | "desc"; placeholder?: string } = $props();

	const options: { key: ItemSort; label: string }[] = [
		{ key: "added", label: "Orden de carga" },
		{ key: "name", label: "Nombre" }
	];

	function pick(key: ItemSort) {
		if (sort === key) dir = dir === "asc" ? "desc" : "asc";
		else {
			sort = key;
			dir = "asc";
		}
	}
</script>

<div class="flex flex-wrap items-center gap-2">
	<div class="relative min-w-40 flex-1">
		<SearchIcon class="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
		<input
			type="search"
			bind:value={query}
			{placeholder}
			aria-label={placeholder}
			onkeydown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
			class="h-8 w-full rounded-md border bg-white pr-2 pl-7 text-sm focus:border-gray-400 focus:outline-none"
		/>
	</div>
	{#each options as opt (opt.key)}
		<button
			type="button"
			aria-pressed={sort === opt.key}
			title={sort === opt.key ? "Invertir el orden" : `Ordenar por ${opt.label.toLowerCase()}`}
			onclick={() => pick(opt.key)}
			class="inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium {sort === opt.key ? 'border-gray-800 bg-gray-800 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}"
		>
			{opt.label}
			{#if sort === opt.key}
				{#if dir === "desc"}<ArrowDownIcon class="h-3.5 w-3.5" />{:else}<ArrowUpIcon class="h-3.5 w-3.5" />{/if}
			{/if}
		</button>
	{/each}
</div>
