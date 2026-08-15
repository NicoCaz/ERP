<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Form from "$lib/components/ui/form/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { expenseSchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import BanIcon from "@lucide/svelte/icons/ban";
	import { enhance as kEnhance } from "$app/forms";

	import type { z } from "zod";

	let { data, form: pageForm } = $props();

	// El paginado es server-side: la lista entera no entra en una pagina.
	let lastPage = $derived(Math.max(1, Math.ceil(data.total / data.limit)));
	const pageUrl = (page: number) => `/gastos?page=${page}&limit=${data.limit}`;

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof expenseSchema>>(data.form as any, {
		// @ts-expect-error Zod version mismatch
		validators: zodClient(expenseSchema)
	});

	const { form: formData, enhance } = form;

	const categoryLabels: Record<string, string> = {
		FUEL: 'Combustible',
		UTILITIES: 'Servicios',
		RENT: 'Alquiler',
		SALARIES: 'Sueldos',
		MAINTENANCE: 'Mantenimiento',
		SUPPLIERS: 'Proveedores',
		OTHER: 'Otro'
	};

	function formatMoney(value: number | string): string {
		return '$' + Number(value).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	function formatDate(iso: string) {
		return new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
	}

	const totalActivo = $derived(
		data.expenses
			.filter((e: any) => e.status === 'ACTIVE')
			.reduce((sum: number, e: any) => sum + Number(e.amount), 0)
	);
</script>

<div class="flex items-center justify-between space-y-2 mb-6">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Gastos</h2>
		<p class="text-muted-foreground">Registrá los gastos operativos del negocio.</p>
	</div>
	<div class="text-right">
		<p class="text-sm text-muted-foreground">Total activo</p>
		<p class="text-2xl font-bold">{formatMoney(totalActivo)}</p>
	</div>
</div>

<div class="grid grid-cols-1 md:grid-cols-3 gap-6">
	<div class="md:col-span-2 rounded-md border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Fecha</Table.Head>
					<Table.Head>Categoría</Table.Head>
					<Table.Head>Descripción</Table.Head>
					<Table.Head class="text-right">Monto</Table.Head>
					<Table.Head class="text-center">Estado</Table.Head>
					<Table.Head class="text-right">Acciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.expenses as expense}
					<Table.Row>
						<Table.Cell>{formatDate(expense.date)}</Table.Cell>
						<Table.Cell>{categoryLabels[expense.category] || expense.category}</Table.Cell>
						<Table.Cell class="max-w-xs truncate">{expense.description}</Table.Cell>
						<Table.Cell class="text-right font-medium">{formatMoney(expense.amount)}</Table.Cell>
						<Table.Cell class="text-center">
							{#if expense.status === 'ACTIVE'}
								<Badge variant="default" class="bg-green-600">Activo</Badge>
							{:else}
								<Badge variant="secondary">Anulado</Badge>
							{/if}
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if expense.status === 'ACTIVE'}
								<form method="POST" action="?/cancel" use:kEnhance class="inline">
									<input type="hidden" name="id" value={expense.id} />
									<Button type="submit" variant="ghost" size="icon" class="text-destructive hover:text-destructive hover:bg-destructive/10">
										<BanIcon class="h-4 w-4" />
									</Button>
								</form>
							{/if}
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row>
						<Table.Cell colspan={6} class="h-24 text-center">
							No hay gastos registrados.
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
		{#if data.total > data.limit}
			<div class="flex justify-center items-center gap-2 border-t p-3">
				{#if data.page > 1}
					<Button variant="outline" size="sm" href={pageUrl(data.page - 1)}>Anterior</Button>
				{/if}
				<span class="px-2 text-sm text-muted-foreground">
					Página {data.page} de {lastPage} · {data.total} gastos
				</span>
				{#if data.page < lastPage}
					<Button variant="outline" size="sm" href={pageUrl(data.page + 1)}>Siguiente</Button>
				{/if}
			</div>
		{/if}
	</div>

	<div class="rounded-md border p-4 bg-card h-fit">
		<h3 class="font-bold text-lg mb-4">Nuevo Gasto</h3>
		<form method="POST" action="?/create" use:enhance class="space-y-4">
			{#if (pageForm as any)?.error}
				<div class="p-3 rounded bg-destructive/10 text-destructive text-sm font-medium">
					{(pageForm as any).error}
				</div>
			{/if}

			<Form.Field {form} name="category">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Categoría</Form.Label>
						<select
							class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
							{...props}
							bind:value={$formData.category}
						>
							{#each Object.entries(categoryLabels) as [value, label]}
								<option {value}>{label}</option>
							{/each}
						</select>
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="amount">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Monto ($)</Form.Label>
						<Input type="number" step="0.01" min="0" {...props} bind:value={$formData.amount} placeholder="Ej. 45000" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="description">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Descripción</Form.Label>
						<Input {...props} bind:value={$formData.description} placeholder="Ej. Carga de combustible Camión 1" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Field {form} name="date">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Fecha</Form.Label>
						<Input type="date" {...props} bind:value={$formData.date} />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>

			<Form.Button class="w-full">
				<PlusIcon class="mr-2 h-4 w-4" />
				Registrar Gasto
			</Form.Button>
		</form>
	</div>
</div>
