<script lang="ts" module>
	export type BarItem = {
		label: string;
		/** null = not enough data: no bar is drawn. */
		value: number | null;
		display: string;
		note?: string;
		/** Reference tick on the same scale (e.g. the average share). */
		marker?: number;
	};
</script>

<script lang="ts">
	let {
		items,
		diverging = false,
		max,
		label
	}: {
		items: BarItem[];
		/** Bars grow from a centered zero: positive to the right, negative to the left. */
		diverging?: boolean;
		/** Value that fills the track. Default: the largest absolute value. */
		max?: number;
		label: string;
	} = $props();

	const scale = $derived(max ?? (Math.max(...items.map((i) => Math.abs(i.value ?? 0))) || 1));
	const pct = (value: number) => Math.min(100, (Math.abs(value) / scale) * 100);
</script>

<ul class="space-y-2.5 tabular-nums" aria-label={label}>
	{#each items as item, i (i)}
		<li>
			<div class="flex items-baseline justify-between gap-3 text-sm">
				<span class="min-w-0 break-words">{item.label}</span>
				<span class="shrink-0 {item.value === null ? 'text-xs text-muted-foreground' : 'font-semibold'}">{item.display}</span>
			</div>
			<div class="relative mt-1 h-2 bg-muted" aria-hidden="true">
				{#if item.value !== null}
					{#if diverging}
						{#if item.value >= 0}
							<div class="absolute inset-y-0 left-1/2 rounded-r bg-chart-1" style:width="{pct(item.value) / 2}%"></div>
						{:else}
							<div class="absolute inset-y-0 right-1/2 rounded-l bg-chart-2" style:width="{pct(item.value) / 2}%"></div>
						{/if}
					{:else}
						<div class="h-full rounded-r bg-chart-1" style:width="{pct(item.value)}%"></div>
					{/if}
				{/if}
				{#if diverging}
					<div class="absolute -inset-y-0.5 left-1/2 w-px bg-muted-foreground"></div>
				{/if}
				{#if item.marker !== undefined}
					<div class="absolute -inset-y-1 w-0.5 bg-foreground ring-1 ring-card" style:left="{pct(item.marker)}%"></div>
				{/if}
			</div>
			{#if item.note}
				<p class="mt-1 text-xs text-muted-foreground">{item.note}</p>
			{/if}
		</li>
	{/each}
</ul>
