<script lang="ts">
	import { page } from "$app/state";
	import { Button } from "$lib/components/ui/button/index.js";
	import GalleryVerticalEndIcon from "@lucide/svelte/icons/gallery-vertical-end";
</script>

<div class="bg-muted flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10">
	<div class="flex w-full max-w-md flex-col items-center gap-6 text-center bg-card p-8 rounded-2xl border shadow-xs">
		<div class="bg-primary text-primary-foreground flex size-10 items-center justify-center rounded-xl shadow-xs">
			<GalleryVerticalEndIcon class="size-5" />
		</div>
		<strong>Sede de Bebidas</strong>
		<div>
			<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Error {page.status}</span>
			<h1 class="mt-1 text-2xl font-bold tracking-tight text-foreground">
				{page.status === 404 ? 'Página no encontrada' : 'Ocurrió un error inesperado'}
			</h1>
			<p class="mt-2 text-sm text-muted-foreground">
				{page.error?.message || 'No se pudo cargar la página solicitada. Intentá recargar o volver al inicio.'}
			</p>
		</div>

		<div class="flex flex-wrap items-center justify-center gap-3 w-full pt-2">
			<Button variant="outline" onclick={() => window.history.back()}>Volver atrás</Button>
			<Button variant="default" href="/" class="w-full sm:w-auto">
				Volver al inicio
			</Button>
			<Button variant="outline" href="/login" class="w-full sm:w-auto">
				Iniciar sesión
			</Button>
		</div>
	</div>
</div>
