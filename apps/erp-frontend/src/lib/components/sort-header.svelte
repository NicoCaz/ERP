<script lang="ts">
	import { page } from "$app/state";
	import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
	import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
	import ArrowUpDownIcon from "@lucide/svelte/icons/arrow-up-down";

	// Column sort link: `?order=<column>&sort=asc|desc` (listParams() reads both).
	// `column` omitted = the list's default column (no `?order=`). `defaultDesc` marks a default
	// column whose natural order is descending (e.g. newest first): its loader must then treat a
	// missing `?sort=` as desc. Clicking the active column flips the direction; another column
	// starts in its natural direction. Keeps the search, resets to page 1.
	let { label, column = "", defaultDesc = false }: { label: string; column?: string; defaultDesc?: boolean } = $props();

	const params = $derived(page.url.searchParams);
	const active = $derived((params.get("order")?.trim() ?? "") === column);
	const desc = $derived(params.has("sort") ? params.get("sort") === "desc" : column === "" && defaultDesc);
	const href = $derived.by(() => {
		const p = new URLSearchParams(params);
		p.delete("page");
		if (active) p.set("sort", desc ? "asc" : "desc");
		else {
			if (column) p.set("order", column);
			else p.delete("order");
			p.delete("sort");
		}
		return `${page.url.pathname}?${p}`;
	});
</script>

<a {href} class="inline-flex items-center gap-1 hover:text-foreground" title="Ordenar por {label.toLowerCase()}">
	{label}
	{#if !active}
		<ArrowUpDownIcon class="h-3.5 w-3.5 opacity-40" />
	{:else if desc}
		<ArrowDownIcon class="h-3.5 w-3.5" />
	{:else}
		<ArrowUpIcon class="h-3.5 w-3.5" />
	{/if}
</a>
