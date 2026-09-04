<script lang="ts">
	import type { LayoutData } from './$types';

	let { children, data }: { children: import('svelte').Snippet; data: LayoutData } = $props();

	const ROLE_LABELS: Record<string, string> = {
		PROPIETARIO: 'Propietario',
		ADMIN: 'Administrador',
		CAJERO_LOCAL: 'Cajero Local',
		CAJERO_DISTRIBUIDORA: 'Cajero Distribuidora'
	};
</script>

<div class="flex h-svh flex-col">
	<header class="flex h-12 items-center justify-between border-b bg-amber-50 px-4">
		<span class="text-sm font-bold text-amber-900">Caja Distribuidora — Sede de Bebidas</span>
		<div class="flex items-center gap-4">
			{#if data.user}
				<span class="text-xs text-amber-800">
					{data.user?.username ?? 'Usuario'}
					<span class="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
						{ROLE_LABELS[data.user.role] ?? data.user.role}
					</span>
				</span>
			{/if}
			<a href="/caja/logout" class="text-xs text-amber-700 hover:text-amber-900">
				Cerrar sesión
			</a>
		</div>
	</header>
	<main class="flex flex-1 overflow-hidden">
		{@render children()}
	</main>
</div>
