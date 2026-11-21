<script lang="ts">
	import { page } from "$app/state";
	import ArrowUpAZIcon from "@lucide/svelte/icons/arrow-up-a-z";
	import ArrowDownZAIcon from "@lucide/svelte/icons/arrow-down-z-a";

	// Alphabetical sort toggle for server-side lists (`?sort=desc`; listParams() reads it).
	// Keeps the search, resets to page 1.
	let { label }: { label: string } = $props();

	const desc = $derived(page.url.searchParams.get("sort") === "desc");
	const href = $derived.by(() => {
		const p = new URLSearchParams(page.url.searchParams);
		p.delete("page");
		if (desc) p.delete("sort");
		else p.set("sort", "desc");
		const str = p.toString();
		return `${page.url.pathname}${str ? "?" + str : ""}`;
	});
</script>

<a {href} class="inline-flex items-center gap-1 hover:text-foreground" title={desc ? "Ordenar A → Z" : "Ordenar Z → A"}>
	{label}
	{#if desc}
		<ArrowDownZAIcon class="h-3.5 w-3.5" />
	{:else}
		<ArrowUpAZIcon class="h-3.5 w-3.5" />
	{/if}
</a>
