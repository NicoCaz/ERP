<script lang="ts">
	let { children } = $props();
</script>

<div class="flex h-svh flex-col">
	<header class="flex h-12 items-center justify-between border-b bg-white px-4">
		<span class="text-sm font-bold text-gray-900">Caja Local — Sede de Bebidas</span>
		<form method="POST" action="/login?/logout">
			<a
				href="/login"
				class="text-xs text-gray-500 hover:text-gray-700"
				onclick="document.cookie='jwt=;path=/;max-age=0'"
			>
				Cerrar sesión
			</a>
		</form>
	</header>
	<main class="flex flex-1 overflow-hidden">
		{@render children()}
	</main>
</div>
