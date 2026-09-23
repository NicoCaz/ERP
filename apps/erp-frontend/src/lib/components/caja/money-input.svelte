<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { cn } from '$lib/utils';

	type Props = HTMLInputAttributes & { ref?: HTMLInputElement | null };

	let { value = $bindable(), ref = $bindable(null), class: className, ...rest }: Props = $props();
</script>

<div class="relative">
	<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
	<input
		bind:this={ref}
		bind:value
		type="number"
		step="0.01"
		placeholder="0.00"
		class={cn('w-full rounded-lg border py-2.5 pl-8 pr-4 text-sm focus:border-blue-500 focus:outline-none', className)}
		{...rest}
	/>
</div>
