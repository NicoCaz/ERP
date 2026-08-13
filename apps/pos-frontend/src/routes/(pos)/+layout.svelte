<script lang="ts">
	import type { LayoutData } from './$types';

	let { children, data }: { children: import('svelte').Snippet; data: LayoutData } = $props();
</script>

<div class="flex h-svh flex-col print:block">
	<header class="flex h-11 items-center justify-between border-b bg-white px-4 print:hidden">
		<div class="flex items-center gap-3">
			<span class="text-sm font-bold text-gray-900">Caja Local</span>
			<span class="text-xs text-gray-400">Sede de Bebidas</span>
		</div>
		<div class="flex items-center gap-4">
			{#if data.user}
				<span class="text-xs text-gray-500">{data.user.username}</span>
			{/if}
			<a
				href="/login"
				class="text-xs text-gray-400 hover:text-gray-600"
				onclick={() => { document.cookie = 'jwt=;path=/;max-age=0'; }}
			>
				Salir
			</a>
		</div>
	</header>
	<main class="flex flex-1 overflow-hidden print:block">
		{@render children()}
	</main>
</div>
