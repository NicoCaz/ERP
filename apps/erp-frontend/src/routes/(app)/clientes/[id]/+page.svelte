<script lang="ts">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from "$app/forms";
	import { SubmitKey } from "$lib/submit-key";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Card from "$lib/components/ui/card/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import ClientFields from "$lib/components/client-fields.svelte";
	import ActiveBadge from "$lib/components/active-badge.svelte";
	import { formatMoney } from "$lib/format-price";

	let { data, form } = $props();

	let submitting = $state(false);
	const submitKey = new SubmitKey();
	const submit: SubmitFunction = ({ action, cancel, formData }) => {
		if (submitting) return cancel();
		const isPayment = action.search === '?/registerPayment';
		if (isPayment) submitKey.attach(formData);
		submitting = true;
		return async ({ result, update }) => {
			if (isPayment) submitKey.settle(result);
			try {
				await update();
			} finally {
				submitting = false;
			}
		};
	};
</script>

<PageHeader
	title="Detalle de Cliente"
	description="Gestioná los datos y la cuenta corriente de {data.client.name}."
	back="/clientes"
/>

<!-- Financial Summary Card -->
<div class="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Title class="text-sm font-medium text-muted-foreground">Saldo en Cuenta Corriente</Card.Title>
		</Card.Header>
		<Card.Content>
			<div class="text-2xl font-bold">{formatMoney(data.client.balance)}</div>
			<p class="text-xs text-muted-foreground mt-1">Deuda acumulada por compras a plazo</p>
		</Card.Content>
	</Card.Root>
</div>

<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
	<!-- Edit Client Form -->
	<div class="lg:col-span-2 rounded-md border p-6 bg-card">
		<h3 class="font-bold text-lg mb-4">Editar Datos del Cliente</h3>

		<form method="POST" action="?/updateClient" use:enhance={submit} class="space-y-6">
			{#if form?.error}
				<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
					{form.error}
				</div>
			{/if}

			<ClientFields values={form?.values ?? data.client} errors={form?.errors} priceTiers={data.priceTiers} />

			<div class="flex justify-end gap-4">
				<Button variant="outline" href="/clientes">Cancelar</Button>
				<Button type="submit" disabled={submitting}>Guardar Cambios</Button>
			</div>
		</form>
	</div>

	<!-- Ledger Info / Sidebar details -->
	<div class="space-y-6">
		<div class="rounded-md border p-6 bg-card">
			<h3 class="font-bold text-lg mb-4">Información de Cuenta</h3>
			<div class="space-y-4 text-sm">
				<div>
					<span class="text-muted-foreground block">Fecha de Alta</span>
					<span class="font-medium">{new Date(data.client.createdAt).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
				</div>
				<div>
					<span class="text-muted-foreground block">Estado del Cliente</span>
					<ActiveBadge active={data.client.isActive} />
				</div>
			</div>
		</div>

		<div class="rounded-md border p-6 bg-card">
			<h3 class="font-bold text-lg mb-4">Registrar Pago</h3>
			<form
				method="POST"
				action="?/registerPayment"
				class="space-y-4"
				use:enhance={submit}
			>
				{#if form?.success}
					<div class="p-3 rounded-md bg-green-50 text-green-700 text-xs font-semibold border border-green-200">
						Pago registrado exitosamente.
					</div>
				{:else if form?.paymentError}
					<div class="p-3 rounded-md bg-destructive/10 text-destructive text-xs font-semibold border border-destructive/20">
						{form.paymentError}
					</div>
				{/if}
				<div class="space-y-1">
					<label for="payment-amount" class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Monto ($) *</label>
					<Input type="number" id="payment-amount" name="amount" min="1" step="0.01" class="tabular-nums" placeholder="Ej: 5000" required />
				</div>
				<div class="space-y-1">
					<label for="payment-desc" class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Descripción</label>
					<Input type="text" id="payment-desc" name="description" placeholder="Ej: Pago de cuenta corriente" />
				</div>
				<Button type="submit" class="w-full" disabled={submitting}>{submitting ? "Registrando..." : "Registrar Pago"}</Button>
			</form>
		</div>
	</div>
</div>
