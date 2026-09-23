<script lang="ts">
	import { page } from "$app/state";
	import { Button } from "$lib/components/ui/button/index.js";

	// Arma sus links desde la URL actual: conserva q/from/to/limit y solo cambia `page`.
	let { total, limit, class: className = "" }: { total: number; limit: number; class?: string } = $props();

	const current = $derived(Number(page.url.searchParams.get("page")) || 1);
	const lastPage = $derived(Math.max(1, Math.ceil(total / limit)));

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

{#if total > limit}
	<div class="flex flex-wrap items-center justify-center gap-1 mt-4 {className}">
		{#if current > 1}
			<Button variant="outline" size="sm" href={href(current - 1)}>Anterior</Button>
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
{/if}
