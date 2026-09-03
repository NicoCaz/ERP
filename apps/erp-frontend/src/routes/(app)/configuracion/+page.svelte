<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { api } from '$lib/services/api';

	interface Settings {
		businessName: string;
		address: string;
		phone: string;
		ticketFooter: string;
		whatsappNumber: string;
		cardSurchargePercent: number;
	}

	interface PageData {
		settings: Settings;
		token: string;
	}

	let { data }: { data: PageData } = $props();

	let businessName = $state(data.settings.businessName);
	let address = $state(data.settings.address);
	let phone = $state(data.settings.phone);
	let ticketFooter = $state(data.settings.ticketFooter);
	let whatsappNumber = $state(data.settings.whatsappNumber);
	let cardSurchargePercent = $state(data.settings.cardSurchargePercent ?? 0);
	let saving = $state(false);
	let feedback = $state<{ type: 'success' | 'error'; message: string } | null>(null);

	async function saveSettings() {
		saving = true;
		feedback = null;
		try {
			await api.patch('/settings', {
				businessName,
				address,
				phone,
				ticketFooter,
				whatsappNumber,
				cardSurchargePercent: Number(cardSurchargePercent) || 0
			}, { token: data.token });
			feedback = { type: 'success', message: 'Configuración guardada correctamente.' };
		} catch (e) {
			feedback = { type: 'error', message: (e as Error).message };
		} finally {
			saving = false;
		}
	}
</script>

<div class="mb-6">
	<h2 class="text-3xl font-bold tracking-tight">Configuración</h2>
	<p class="text-muted-foreground">Datos del negocio y configuración del ticket.</p>
</div>

<div class="max-w-2xl">
	{#if feedback}
		<div
			class="p-4 rounded-md mb-4 font-medium {feedback.type === 'success'
				? 'bg-green-50 text-green-800 border border-green-200'
				: 'bg-destructive/10 text-destructive border border-destructive/20'}"
		>
			{feedback.message}
		</div>
	{/if}

	<div class="border rounded-md p-6 space-y-4 bg-card">
		<div class="space-y-2">
			<label for="businessName" class="text-sm font-medium">Nombre del Negocio</label>
			<Input id="businessName" bind:value={businessName} placeholder="Ej. Distribuidora Norte" />
		</div>

		<div class="space-y-2">
			<label for="address" class="text-sm font-medium">Dirección</label>
			<Input id="address" bind:value={address} placeholder="Ej. Av. Corrientes 1234, CABA" />
		</div>

		<div class="grid grid-cols-2 gap-4">
			<div class="space-y-2">
				<label for="phone" class="text-sm font-medium">Teléfono</label>
				<Input id="phone" bind:value={phone} placeholder="Ej. 011-4567-8900" />
			</div>
			<div class="space-y-2">
				<label for="whatsappNumber" class="text-sm font-medium">WhatsApp</label>
				<Input id="whatsappNumber" bind:value={whatsappNumber} placeholder="Ej. +5491155551234" />
			</div>
		</div>

		<div class="space-y-2">
			<label for="ticketFooter" class="text-sm font-medium">Pie de Ticket</label>
			<textarea
				id="ticketFooter"
				class="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
				bind:value={ticketFooter}
				placeholder="Texto que aparecerá al pie del ticket impreso"
			></textarea>
		</div>

		<div class="space-y-2">
			<label for="cardSurchargePercent" class="text-sm font-medium">Recargo Tarjeta (%)</label>
			<Input
				id="cardSurchargePercent"
				type="number"
				step="0.01"
				min="0"
				max="100"
				bind:value={cardSurchargePercent}
				placeholder="Ej. 10"
			/>
			<p class="text-xs text-muted-foreground">
				Recargo fijo para todos los productos cuando el cliente paga con tarjeta. Se aplica automáticamente en caja y no se puede modificar desde allí.
			</p>
		</div>
	</div>

	<div class="flex justify-end mt-4">
		<Button onclick={saveSettings} disabled={saving}>
			{saving ? 'Guardando...' : 'Guardar Configuración'}
		</Button>
	</div>
</div>
