<script lang="ts">
	import type { LayoutData } from './$types';
	import { ROLE_LABELS } from '$lib/labels';
	import PriceSignBell from '$lib/components/price-sign-bell.svelte';

	let { children, data }: { children: import('svelte').Snippet; data: LayoutData } = $props();
</script>

<div class="flex h-svh flex-col print:block print:h-auto print:overflow-visible">
	<header class="flex h-12 items-center justify-between border-b bg-indigo-50 px-4 print:hidden">
		<span class="text-sm font-bold text-indigo-900">Caja Distribuidora — Sede de Bebidas</span>
		<div class="flex items-center gap-4">
			<a href="/caja/presupuestos" class="text-sm font-semibold text-indigo-800 hover:underline">Presupuestos</a>
			<PriceSignBell count={data.signAlertCount} />
			{#if data.user}
				<span class="text-xs text-indigo-800">
					{data.user?.username ?? 'Usuario'}
					<span class="ml-1 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
						{ROLE_LABELS[data.user.role] ?? data.user.role}
					</span>
				</span>
			{/if}
			<a href="/caja/logout" class="text-xs text-indigo-700 hover:text-indigo-900">
				Cerrar sesión
			</a>
		</div>
	</header>
	<main class="flex flex-1 overflow-hidden print:block print:h-auto print:overflow-visible">
		{@render children()}
	</main>
</div>
