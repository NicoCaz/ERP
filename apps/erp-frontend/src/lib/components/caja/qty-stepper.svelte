<script lang="ts">
	type Props = { quantity: number; onchange: (qty: number) => void; accent?: 'blue' | 'amber' };

	let { quantity, onchange, accent = 'blue' }: Props = $props();

	const btn =
		'flex h-7 w-7 items-center justify-center rounded-md border text-sm font-bold text-gray-600 hover:bg-gray-100 active:bg-gray-200';
</script>

<div class="flex items-center gap-1.5">
	<!-- preventDefault on mousedown: buttons never take focus, so the scanner's Enter stays in the search box. -->
	<button onmousedown={(e) => e.preventDefault()} onclick={() => onchange(quantity - 1)} class={btn}>−</button>
	<input
		type="number"
		value={quantity}
		min="1"
		class="w-10 rounded border py-1 text-center text-sm focus:outline-none {accent === 'amber'
			? 'focus:border-amber-400'
			: 'focus:border-blue-400'}"
		onchange={(e) => {
			const v = parseInt(e.currentTarget.value, 10);
			if (!isNaN(v)) onchange(v);
		}}
	/>
	<button onmousedown={(e) => e.preventDefault()} onclick={() => onchange(quantity + 1)} class={btn}>+</button>
</div>
