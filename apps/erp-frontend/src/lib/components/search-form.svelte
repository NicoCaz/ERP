<script lang="ts">
	import { page } from "$app/state";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";

	// Búsqueda server-side por `?q=`: el loader lee el mismo parámetro con listParams().
	let { placeholder, total, noun }: { placeholder: string; total: number; noun: string } = $props();

	const q = $derived(page.url.searchParams.get("q")?.trim() ?? "");
</script>

<form method="GET" class="flex items-center gap-2 py-4">
	<Input name="q" {placeholder} aria-label={placeholder} class="max-w-sm" value={q} />
	<Button type="submit" variant="secondary">Buscar</Button>
	{#if q}
		<Button variant="ghost" href={page.url.pathname}>Limpiar</Button>
	{/if}
	<span class="ml-auto text-sm text-muted-foreground">
		{total} {noun}{total === 1 ? "" : "s"}
	</span>
</form>
