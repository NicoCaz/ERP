<script lang="ts">
	import { Input } from "$lib/components/ui/input/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import FieldError, { invalid, type FieldErrors } from "$lib/components/field-error.svelte";

	type Text = string | null | undefined;

	// Campos compartidos por el alta y la edición de cliente B2B.
	let {
		values,
		errors,
		priceTiers
	}: {
		values: { name?: Text; businessName?: Text; cuit?: Text; phone?: Text; email?: Text; address?: Text; priceTierId?: Text };
		errors: FieldErrors;
		priceTiers: { id: string; name: string; isDefault: boolean }[];
	} = $props();

	const fields: {
		name: "name" | "businessName" | "cuit" | "phone" | "email" | "address";
		label: string;
		placeholder?: string;
		type?: "email";
		required?: boolean;
	}[] = [
		{ name: "name", label: "Nombre / Razón Social *", placeholder: "Ej. Distribuidora Sur", required: true },
		{ name: "businessName", label: "Nombre de Fantasía" },
		{ name: "cuit", label: "CUIT", placeholder: "Sin guiones" },
		{ name: "phone", label: "Teléfono" },
		{ name: "email", label: "Email", type: "email" },
		{ name: "address", label: "Dirección de Envío" }
	];
</script>

<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
	{#each fields as field (field.name)}
		<div class="space-y-2">
			<Label for={field.name}>{field.label}</Label>
			<Input
				id={field.name}
				name={field.name}
				type={field.type}
				value={values[field.name] ?? ""}
				placeholder={field.placeholder}
				required={field.required}
				{...invalid(errors, field.name)}
			/>
			<FieldError {errors} name={field.name} />
		</div>
	{/each}
</div>

<div class="border rounded-md p-4 space-y-4 bg-muted/20">
	<h3 class="font-semibold text-lg">Finanzas y Ventas</h3>
	<div class="space-y-2">
		<Label for="priceTierId">Lista de Precios *</Label>
		<select
			id="priceTierId"
			name="priceTierId"
			value={values.priceTierId ?? ""}
			class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
			{...invalid(errors, "priceTierId")}
		>
			{#if !priceTiers.some((t) => t.isDefault)}
				<option value="">General (Por Defecto)</option>
			{/if}
			{#each priceTiers as tier (tier.id)}
				<option value={tier.id}>{tier.name} {tier.isDefault ? "(Por Defecto)" : ""}</option>
			{/each}
		</select>
		<FieldError {errors} name="priceTierId" />
	</div>
</div>
