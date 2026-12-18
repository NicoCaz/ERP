<script lang="ts">
	import { page } from "$app/state";
	import { Button } from "$lib/components/ui/button/index.js";
	import { parsePage } from "$lib/list-params";

	// Arma sus links desde la URL actual: conserva q/from/to/limit y solo cambia `page`.
	let { total, limit, class: className = "" }: { total: number; limit: number; class?: string } = $props();

	const lastPage = $derived(Math.max(1, Math.ceil(total / limit)));
	const requested = $derived(parsePage(page.url.searchParams.get("page")));
	const pastEnd = $derived(requested > lastPage);
	// Clamped for the buttons; `requested` still shows a way back from a page past the end.
	const current = $derived(Math.min(requested, lastPage));
	const firstShown = $derived(total === 0 ? 0 : (current - 1) * limit + 1);
	const lastShown = $derived(Math.min(total, current * limit));

	function href(p: number): string {
		const params = new URLSearchParams(page.url.searchParams);
		params.set("page", String(p));
		return `?${params}`;
	}

	function getPages(current: number, totalPages: number): (number | "...")[] {
		const c = Math.max(1, Math.min(current, totalPages));
		if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
		if (c <= 4) return [1, 2, 3, 4, 5, "...", totalPages];
		if (c >= totalPages - 3) return [1, "...", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
		return [1, "...", c - 1, c, c + 1, "...", totalPages];
	}
</script>

{#if total > limit || requested > 1}
	<nav aria-label="Paginación" class="mt-4 flex flex-col items-center gap-2 {className}">
		{#if pastEnd}
			<p class="text-xs text-muted-foreground">La página {requested} está vacía: hay {lastPage} {lastPage === 1 ? "página" : "páginas"} ({total} en total).</p>
		{:else}
			<p class="text-xs text-muted-foreground">Mostrando {firstShown}–{lastShown} de {total}</p>
		{/if}
		<div class="flex flex-wrap items-center justify-center gap-1">
		{#if requested > 1}
			<Button variant="outline" size="sm" href={href(Math.min(requested - 1, lastPage))}>Anterior</Button>
		{/if}
		{#each getPages(current, lastPage) as p}
			{#if p === "..."}
				<span class="px-2 text-sm text-muted-foreground select-none">...</span>
			{:else}
				<Button
					variant={p === current ? "default" : "outline"}
					size="sm"
					class="min-w-9"
					href={href(p)}
					aria-current={p === current ? "page" : undefined}
				>
					{p}
				</Button>
			{/if}
		{/each}
		{#if current < lastPage}
			<Button variant="outline" size="sm" href={href(current + 1)}>Siguiente</Button>
		{/if}
		</div>
	</nav>
{/if}
