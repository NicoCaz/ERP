<script lang="ts">
	import * as Form from "$lib/components/ui/form/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Switch } from "$lib/components/ui/switch/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import * as Card from "$lib/components/ui/card/index.js";
	import { clientSchema } from "../nuevo/schema";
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
		<h2 class="text-3xl font-bold tracking-tight">Detalle de Cliente</h2>
		<p class="text-muted-foreground">Gestioná los datos y límites financieros de {data.client.name}.</p>
	</div>
</div>

<!-- Financial Summary Cards -->
<div class="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Title class="text-sm font-medium text-muted-foreground">Saldo en Cuenta Corriente</Card.Title>
		</Card.Header>
		<Card.Content>
			<div class="text-2xl font-bold">${Number(data.client.balance || 0).toLocaleString('es-AR')}</div>
			<p class="text-xs text-muted-foreground mt-1">Deuda acumulada por compras a plazo</p>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Title class="text-sm font-medium text-muted-foreground">Límite de Crédito</Card.Title>
		</Card.Header>
		<Card.Content>
			<div class="text-2xl font-bold">
				{#if data.client.unlimitedCredit}
					Ilimitado
				{:else}
					${Number(data.client.creditLimit || 0).toLocaleString('es-AR')}
				{/if}
			</div>
			<p class="text-xs text-muted-foreground mt-1">Tope máximo de deuda permitida</p>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header class="pb-2">
			<Card.Title class="text-sm font-medium text-muted-foreground">Crédito Disponible</Card.Title>
		</Card.Header>
		<Card.Content>
			<div class="text-2xl font-bold">
				{#if data.ledger?.creditAvailable === null}
					Ilimitado
				{:else}
					${Number(data.ledger?.creditAvailable || 0).toLocaleString('es-AR')}
				{/if}
			</div>
			<p class="text-xs text-muted-foreground mt-1">Crédito restante para nuevos pedidos</p>
		</Card.Content>
	</Card.Root>
</div>

<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
	<!-- Edit Client Form -->
	<div class="lg:col-span-2 rounded-md border p-6 bg-card">
		<h3 class="font-bold text-lg mb-4">Editar Datos del Cliente</h3>
		
		<form method="POST" action="?/updateClient" use:enhance class="space-y-6">
			{#if (pageForm as any)?.error}
				<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
					{(pageForm as any).error}
				</div>
			{/if}
			
			<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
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
				<h4 class="font-semibold text-base">Finanzas y Ventas</h4>
				
				<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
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
				<Form.Button>Guardar Cambios</Form.Button>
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
					<Badge variant={data.client.isActive ? "default" : "secondary"} class={data.client.isActive ? "bg-green-600" : ""}>
						{data.client.isActive ? 'Activo' : 'Inactivo'}
					</Badge>
				</div>
			</div>
		</div>

		<div class="rounded-md border p-6 bg-card">
			<h3 class="font-bold text-lg mb-4">Registrar Pago</h3>
			<form method="POST" action="?/registerPayment" class="space-y-4">
				{#if pageForm?.success}
					<div class="p-3 rounded-md bg-green-50 text-green-700 text-xs font-semibold border border-green-200">
						Pago registrado exitosamente.
					</div>
				{:else if (pageForm as any)?.error}
					<div class="p-3 rounded-md bg-destructive/10 text-destructive text-xs font-semibold border border-destructive/20">
						{(pageForm as any).error}
					</div>
				{/if}
				<div class="space-y-1">
					<label for="payment-amount" class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Monto ($) *</label>
					<Input type="number" id="payment-amount" name="amount" min="1" step="any" placeholder="Ej: 5000" required />
				</div>
				<div class="space-y-1">
					<label for="payment-desc" class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Descripción</label>
					<Input type="text" id="payment-desc" name="description" placeholder="Ej: Pago de cuenta corriente" />
				</div>
				<Button type="submit" class="w-full">Registrar Pago</Button>
			</form>
		</div>
	</div>
</div>
