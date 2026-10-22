<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import BanknoteIcon from '@lucide/svelte/icons/banknote';
	import MoneyInput from './money-input.svelte';

	type Props = { title: string; accent?: 'blue' | 'amber'; cajaNumber?: number };

	let { title, accent = 'blue', cajaNumber = 1 }: Props = $props();

	const amber = $derived(accent === 'amber');

	function selectCaja(n: number) {
		document.cookie = `caja_terminal=${n}; path=/; max-age=31536000; SameSite=Lax`;
		window.location.search = `?caja=${n}`;
	}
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
			{#if !amber}
				<div class="mt-2.5 mb-1 flex items-center justify-center gap-2">
					<span class="text-xs text-gray-400 font-medium mr-1">Esta compu es:</span>
					{#each [1, 2, 3] as n}
						<button
							type="button"
							onclick={() => selectCaja(n)}
							class="rounded-lg px-3 py-1 text-xs font-bold transition-all {cajaNumber === n
								? 'bg-blue-600 text-white shadow'
								: 'bg-gray-100 text-gray-600 hover:bg-gray-200'}"
						>
							Caja {n}
						</button>
					{/each}
				</div>
			{/if}
			<input type="hidden" name="cajaNumber" value={cajaNumber} />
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
