<script lang="ts">
	import { enhance } from "$app/forms";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PageHeader from "$lib/components/page-header.svelte";

	let { data, form } = $props();

	let saving = $state(false);
</script>

<PageHeader title="Configuración" description="Datos del negocio y configuración del ticket." />

<form
	method="POST"
	action="?/save"
	class="max-w-2xl"
	use:enhance={() => {
		saving = true;
		return async ({ update }) => {
			await update({ reset: false });
			saving = false;
		};
	}}
>
	{#if form?.success}
		<div class="p-4 rounded-md mb-4 font-medium bg-green-50 text-green-800 border border-green-200">
			Configuración guardada correctamente.
		</div>
	{:else if form?.error}
		<div class="p-4 rounded-md mb-4 font-medium bg-destructive/10 text-destructive border border-destructive/20">
			{form.error}
		</div>
	{/if}

	<div class="border rounded-md p-6 space-y-4 bg-card">
		<div class="space-y-2">
			<label for="businessName" class="text-sm font-medium">Nombre del Negocio</label>
			<Input id="businessName" name="businessName" value={data.settings.businessName} placeholder="Ej. Distribuidora Norte" />
		</div>

		<div class="space-y-2">
			<label for="address" class="text-sm font-medium">Dirección</label>
			<Input id="address" name="address" value={data.settings.address} placeholder="Ej. Av. Corrientes 1234, CABA" />
		</div>

		<div class="grid grid-cols-2 gap-4">
			<div class="space-y-2">
				<label for="phone" class="text-sm font-medium">Teléfono</label>
				<Input id="phone" name="phone" value={data.settings.phone} placeholder="Ej. 011-4567-8900" />
			</div>
		</div>

		<div class="space-y-2">
			<label for="ticketFooter" class="text-sm font-medium">Pie de Ticket</label>
			<textarea
				id="ticketFooter"
				name="ticketFooter"
				class="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
				value={data.settings.ticketFooter}
				placeholder="Texto que aparecerá al pie del ticket impreso"
			></textarea>
		</div>

		<div class="space-y-2">
			<label for="cardSurchargePercent" class="text-sm font-medium">Recargo Tarjeta (%)</label>
			<Input
				id="cardSurchargePercent"
				name="cardSurchargePercent"
				type="number"
				step="0.01"
				min="0"
				max="100"
				value={data.settings.cardSurchargePercent}
				placeholder="Ej. 10"
			/>
			<p class="text-xs text-muted-foreground">
				Recargo fijo para todos los productos cuando el cliente paga con tarjeta. Se aplica automáticamente en caja y no se puede modificar desde allí.
			</p>
		</div>
	</div>

	<div class="flex justify-end mt-4">
		<Button type="submit" disabled={saving}>
			{saving ? 'Guardando...' : 'Guardar Configuración'}
		</Button>
	</div>
</form>
