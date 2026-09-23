<script lang="ts">
	import type { Snippet } from "svelte";
	import { Button } from "$lib/components/ui/button/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";

	let {
		title,
		description,
		back,
		class: className = "mb-6",
		children
	}: { title: string; description?: string; back?: string; class?: string; children?: Snippet } = $props();
</script>

<div class="flex flex-wrap items-center justify-between gap-4 {className}">
	<div class="flex items-center gap-4">
		{#if back}
			<Button variant="outline" size="icon" href={back} aria-label="Volver">
				<ChevronLeftIcon class="h-4 w-4" />
			</Button>
		{/if}
		<div>
			<h2 class="text-3xl font-bold tracking-tight">{title}</h2>
			{#if description}
				<p class="text-muted-foreground">{description}</p>
			{/if}
		</div>
	</div>
	{@render children?.()}
</div>
