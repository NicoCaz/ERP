<script lang="ts">
	import ChatPanel from '$lib/components/ai/chat-panel.svelte';
</script>

<svelte:head>
	<title>Asistente IA · Sede de Bebidas</title>
</svelte:head>

<div class="flex flex-1 flex-col min-h-0 h-full">
	<div class="hidden sm:block mb-3 shrink-0">
		<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Asistente IA</h1>
		<p class="text-xs text-muted-foreground sm:text-sm">
			Hacé preguntas en lenguaje natural para consultar ventas, stock, cuentas corrientes y reportes.
		</p>
	</div>

	<ChatPanel />
</div>
