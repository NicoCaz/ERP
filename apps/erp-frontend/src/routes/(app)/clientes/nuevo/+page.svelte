<script lang="ts">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from "$app/forms";
	import { Button } from "$lib/components/ui/button/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import ClientFields from "$lib/components/client-fields.svelte";

	let { data, form } = $props();

	let submitting = $state(false);
	const submit: SubmitFunction = ({ cancel }) => {
		if (submitting) return cancel();
		submitting = true;
		return async ({ update }) => {
			try {
				await update();
			} finally {
				submitting = false;
			}
		};
	};
</script>

<PageHeader title="Nuevo Cliente" description="Completá los datos para el alta del cliente B2B." back="/clientes" />

<div class="max-w-2xl">
	<form method="POST" use:enhance={submit} class="space-y-6">
		{#if form?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{form.error}
			</div>
		{/if}

		<ClientFields values={form?.values ?? { priceTierId: data.priceTierId }} errors={form?.errors} priceTiers={data.priceTiers} />

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/clientes">Cancelar</Button>
			<Button type="submit" disabled={submitting}>Crear Cliente</Button>
		</div>
	</form>
</div>
