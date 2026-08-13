<script lang="ts">
	let { children } = $props();
</script>

<div class="flex h-svh flex-col">
	<header class="flex h-12 items-center justify-between border-b bg-amber-50 px-4">
		<span class="text-sm font-bold text-amber-900">Caja Distribuidora — Sede de Bebidas</span>
		<a
			href="/login"
			class="text-xs text-amber-700 hover:text-amber-900"
			onclick={() => { document.cookie = 'jwt=;path=/;max-age=0'; }}
		>
			Cerrar sesión
		</a>
	</header>
	<main class="flex flex-1 overflow-hidden">
		{@render children()}
	</main>
</div>
