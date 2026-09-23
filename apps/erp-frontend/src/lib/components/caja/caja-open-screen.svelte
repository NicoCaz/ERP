<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import BanknoteIcon from '@lucide/svelte/icons/banknote';
	import MoneyInput from './money-input.svelte';

	type Props = { title: string; accent?: 'blue' | 'amber' };

	let { title, accent = 'blue' }: Props = $props();

	const amber = $derived(accent === 'amber');
</script>

<!-- La action `open` de la página abre la sesión con su canal; el load la trae de vuelta. -->
<div class="flex flex-1 items-center justify-center {amber ? 'bg-amber-50/40' : 'bg-gray-50'}">
	<form
		method="POST"
		action="?/open"
		use:enhance
		class="w-full max-w-md space-y-5 rounded-2xl border bg-white p-10 shadow-lg"
	>
		<div class="text-center">
			<div
				class="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full {amber
					? 'bg-amber-100 text-amber-700'
					: 'bg-blue-100 text-blue-700'}"
			>
				<BanknoteIcon class="h-8 w-8" />
			</div>
			<h2 class="text-xl font-bold text-gray-900">{title}</h2>
			<p class="mt-1 text-sm text-gray-500">Contá el efectivo inicial para comenzar tu turno.</p>
		</div>
		{#if page.form?.openError}
			<div class="rounded-lg bg-red-50 p-3 text-sm text-red-700">{page.form.openError}</div>
		{/if}
		<div>
			<label for="opening" class="mb-1 block text-sm font-medium text-gray-700">Efectivo inicial</label>
			<MoneyInput
				id="opening"
				name="openingCash"
				min="0"
				autofocus
				class="py-3 text-lg focus:ring-2 {amber
					? 'focus:border-amber-500 focus:ring-amber-200'
					: 'focus:border-blue-500 focus:ring-blue-200'}"
			/>
		</div>
		<button
			class="w-full rounded-lg py-3 text-base font-semibold text-white transition-colors {amber
				? 'bg-amber-700 hover:bg-amber-800'
				: 'bg-blue-700 hover:bg-blue-800 active:bg-blue-900'}"
		>
			Abrir Caja
		</button>
	</form>
</div>
