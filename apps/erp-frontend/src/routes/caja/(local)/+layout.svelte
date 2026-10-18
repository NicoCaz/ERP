<script lang="ts">
	import type { LayoutData } from './$types';
	import { ROLE_LABELS } from '$lib/labels';
	import PriceSignBell from '$lib/components/price-sign-bell.svelte';

	let { children, data }: { children: import('svelte').Snippet; data: LayoutData } = $props();
</script>

<!-- La página marca data-wholesale en modo mayorista; el header se tiñe solo con CSS. -->
<div class="group flex h-svh flex-col print:block">
	<header class="flex h-11 items-center justify-between border-b bg-white px-4 print:hidden group-has-[[data-wholesale]]:border-amber-400 group-has-[[data-wholesale]]:bg-amber-200">
		<div class="flex items-center gap-3">
			<span class="text-sm font-bold text-gray-900">Caja Local</span>
			<span class="hidden rounded bg-amber-500 px-2 py-0.5 text-xs font-bold text-white group-has-[[data-wholesale]]:inline">MAYORISTA</span>
			<span class="text-xs text-gray-400">Sede de Bebidas</span>
		</div>
		<div class="flex items-center gap-4">
			<PriceSignBell count={data.signAlertCount} />
			{#if data.user}
				<span class="text-xs text-gray-500">
					{data.user?.username ?? 'Usuario'}
					<span class="ml-1 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
						{ROLE_LABELS[data.user.role] ?? data.user.role}
					</span>
				</span>
			{/if}
			<a href="/caja/logout" class="text-xs text-gray-400 hover:text-gray-600">
				Salir
			</a>
		</div>
	</header>
	<main class="flex flex-1 overflow-hidden print:block">
		{@render children()}
	</main>
</div>
