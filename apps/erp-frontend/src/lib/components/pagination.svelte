<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";

	let {
		page,
		total,
		limit,
		pageUrl,
		class: className = ""
	}: {
		page: number;
		total: number;
		limit: number;
		pageUrl: (page: number) => string;
		class?: string;
	} = $props();

	let lastPage = $derived(Math.max(1, Math.ceil(total / limit)));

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
		{#if page > 1}
			<Button variant="outline" size="sm" href={pageUrl(page - 1)}>Anterior</Button>
		{/if}
		{#each getPages(page, lastPage) as p}
			{#if p === "..."}
				<span class="px-2 text-sm text-muted-foreground select-none">...</span>
			{:else}
				<Button
					variant={p === page ? "default" : "outline"}
					size="sm"
					class="min-w-9"
					href={pageUrl(p)}
					aria-current={p === page ? "page" : undefined}
				>
					{p}
				</Button>
			{/if}
		{/each}
		{#if page < lastPage}
			<Button variant="outline" size="sm" href={pageUrl(page + 1)}>Siguiente</Button>
		{/if}
	</div>
{/if}
