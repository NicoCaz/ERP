<script lang="ts">
	import ChatPanel from '$lib/components/ai/chat-panel.svelte';
</script>

<svelte:head>
	<title>Asistente IA · Sede de Bebidas</title>
</svelte:head>

<div class="flex flex-col gap-3">
	<div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
		<div>
			<h1 class="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Asistente IA</h1>
			<p class="text-xs text-muted-foreground sm:text-sm">
				Hacé preguntas en lenguaje natural para consultar ventas, stock, cuentas corrientes y reportes.
			</p>
		</div>
	</div>

	<ChatPanel />
</div>
