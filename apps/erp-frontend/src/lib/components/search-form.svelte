<script lang="ts">
	import { page } from "$app/state";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";

	// Búsqueda por `?q=`: el loader (o la página, con matchesQuery) lee el mismo parámetro con listParams().
	// The column sort (`order`/`sort`) always survives a search.
	let {
		placeholder,
		total,
		noun,
		preserveParams: extraParams = []
	}: { placeholder: string; total: number; noun: string; preserveParams?: string[] } = $props();

	const preserveParams = $derived(["order", "sort", ...extraParams]);

	const q = $derived(page.url.searchParams.get("q")?.trim() ?? "");

	const clearHref = $derived.by(() => {
		const p = new URLSearchParams();
		for (const key of preserveParams) {
			const val = page.url.searchParams.get(key);
			if (val) p.set(key, val);
		}
		const str = p.toString();
		return `${page.url.pathname}${str ? '?' + str : ''}`;
	});
</script>

<form method="GET" class="flex flex-wrap items-center gap-2 py-4">
	{#each preserveParams as key}
		{#if page.url.searchParams.get(key)}
			<input type="hidden" name={key} value={page.url.searchParams.get(key)} />
		{/if}
	{/each}
	<Input name="q" {placeholder} aria-label={placeholder} class="max-w-sm" value={q} />
	<Button type="submit" variant="secondary">Buscar</Button>
	{#if q}
		<Button variant="ghost" href={clearHref}>Limpiar</Button>
	{/if}
	<span class="ml-auto text-sm text-muted-foreground">
		{total} {noun}{total === 1 ? "" : /[aeiou]$/i.test(noun) ? "s" : "es"}
	</span>
</form>
