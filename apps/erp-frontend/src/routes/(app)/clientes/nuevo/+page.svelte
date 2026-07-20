<script lang="ts">
	import * as Form from "$lib/components/ui/form/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Switch } from "$lib/components/ui/switch/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { clientSchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";

	import type { z } from "zod";

	let { data, form: pageForm } = $props();

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof clientSchema>>(data.form as any, {
		// @ts-expect-error Zod version mismatch
		validators: zodClient(clientSchema)
	});

	const { form: formData, enhance } = form;
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/clientes">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Nuevo Cliente</h2>
		<p class="text-muted-foreground">Completá los datos para el alta del cliente B2B.</p>
	</div>
</div>

<div class="max-w-2xl">
	<form method="POST" use:enhance class="space-y-6">
		{#if (pageForm as any)?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{(pageForm as any).error}
			</div>
		{/if}
		<div class="grid grid-cols-2 gap-4">
			<Form.Field {form} name="name">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Nombre / Razón Social *</Form.Label>
						<Input {...props} bind:value={$formData.name} placeholder="Ej. Distribuidora Sur" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="businessName">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Nombre de Fantasía</Form.Label>
						<Input {...props} bind:value={$formData.businessName} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="cuit">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>CUIT</Form.Label>
						<Input {...props} bind:value={$formData.cuit} placeholder="Sin guiones" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="phone">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Teléfono</Form.Label>
						<Input {...props} bind:value={$formData.phone} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="email">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Email</Form.Label>
						<Input type="email" {...props} bind:value={$formData.email} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="address">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Dirección de Envío</Form.Label>
						<Input {...props} bind:value={$formData.address} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<div class="border rounded-md p-4 space-y-4 bg-muted/20">
			<h3 class="font-semibold text-lg">Finanzas y Ventas</h3>
			
			<div class="grid grid-cols-2 gap-4">
				<Form.Field {form} name="priceTierId">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Lista de Precios *</Form.Label>
							<select 
								class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
								{...props} 
								bind:value={$formData.priceTierId}
							>
									{#if !data.priceTiers.some(t => t.isDefault)}
										<option value="">General (Por Defecto)</option>
									{/if}
									{#each data.priceTiers as tier}
										<option value={tier.id}>{tier.name} {tier.isDefault ? '(Por Defecto)' : ''}</option>
									{/each}
							</select>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="creditLimit">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Límite de Crédito ($)</Form.Label>
							<Input type="number" {...props} bind:value={$formData.creditLimit} disabled={$formData.unlimitedCredit} />
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>

			<Form.Field {form} name="unlimitedCredit" class="flex flex-row items-center justify-between rounded-lg border p-4">
				<Form.Control>
					{#snippet children({ props })}
						<div class="space-y-0.5">
							<Form.Label class="text-base">Crédito Ilimitado</Form.Label>
							<Form.Description>
								Permitir a este cliente realizar pedidos sin límite de deuda.
							</Form.Description>
						</div>
						<Switch {...props} bind:checked={$formData.unlimitedCredit} />
					{/snippet}
				</Form.Control>
			</Form.Field>
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/clientes">Cancelar</Button>
			<Form.Button>Crear Cliente</Form.Button>
		</div>
	</form>
</div>
