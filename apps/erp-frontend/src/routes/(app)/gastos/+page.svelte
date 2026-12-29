<script lang="ts">
	import ConfirmDialog, { FormConfirmation } from "$lib/components/confirm-dialog.svelte";
	import { enhance } from "$app/forms";
	import { SubmitKey } from "$lib/submit-key";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import BanIcon from "@lucide/svelte/icons/ban";
	import Pagination from "$lib/components/pagination.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import SortHeader from "$lib/components/sort-header.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import ActiveBadge from "$lib/components/active-badge.svelte";
	import FieldError, { invalid } from "$lib/components/field-error.svelte";
	import { formatDate, formatMoney } from "$lib/format-price";

	// La busqueda, el orden y el paginado son server-side: la lista entera no entra en una pagina.
	let { data, form } = $props();

	const categoryLabels: Record<string, string> = {
		FUEL: 'Combustible',
		UTILITIES: 'Servicios',
		RENT: 'Alquiler',
		SALARIES: 'Sueldos',
		MAINTENANCE: 'Mantenimiento',
		SUPPLIERS: 'Proveedores',
		OTHER: 'Otro'
	};

	let submitting = $state(false);
	const submitKey = new SubmitKey();

	const confirmation = new FormConfirmation();
</script>

<PageHeader title="Gastos" description="Registrá los gastos operativos del negocio.">
	<div class="text-right">
		<p class="text-sm text-muted-foreground">Total activo</p>
		<p class="text-2xl font-bold">{formatMoney(data.activeTotal)}</p>
	</div>
</PageHeader>

<SearchForm placeholder="Buscar por descripción..." total={data.total} noun="gasto" />

<div class="grid grid-cols-1 md:grid-cols-3 gap-6">
	<div class="md:col-span-2 rounded-md border bg-card">
		<Table.Root class="tabular-nums">
			<Table.Header>
				<Table.Row>
					<Table.Head><SortHeader label="Fecha" defaultDesc /></Table.Head>
					<Table.Head><SortHeader label="Categoría" column="category" /></Table.Head>
					<Table.Head><SortHeader label="Descripción" column="description" /></Table.Head>
					<Table.Head class="text-right"><SortHeader label="Monto" column="amount" /></Table.Head>
					<Table.Head class="text-center"><SortHeader label="Estado" column="status" /></Table.Head>
					<Table.Head class="text-right">Acciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.expenses as expense (expense.id)}
					<Table.Row>
						<Table.Cell>{formatDate(expense.date)}</Table.Cell>
						<Table.Cell>{categoryLabels[expense.category] || expense.category}</Table.Cell>
						<Table.Cell class="max-w-xs truncate" title={expense.description}>{expense.description}</Table.Cell>
						<Table.Cell class="text-right font-medium">{formatMoney(expense.amount)}</Table.Cell>
						<Table.Cell class="text-center">
							<ActiveBadge active={expense.status === 'ACTIVE'} labels={['Activo', 'Anulado']} />
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if expense.status === 'ACTIVE'}
								<form method="POST" action="?/cancel" use:enhance={confirmation.submit(() => `¿Anular el gasto “${expense.description}”?`)} class="inline">
									<input type="hidden" name="id" value={expense.id} />
									<Button type="submit" disabled={confirmation.submitting} variant="ghost" size="icon" aria-label="Anular gasto" class="text-destructive hover:text-destructive hover:bg-destructive/10">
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
		<Pagination total={data.total} limit={data.limit} class="border-t p-3 mt-0" />
	</div>

	<div class="rounded-md border p-4 bg-card h-fit">
		<h3 class="font-bold text-lg mb-4">Nuevo Gasto</h3>
		<form
			method="POST"
			action="?/create"
			use:enhance={({ cancel, formData }) => {
				if (submitting) return cancel();
				submitKey.attach(formData);
				submitting = true;
				return async ({ result, update }) => {
					submitKey.settle(result);
					await update();
					submitting = false;
				};
			}}
			class="space-y-4"
		>
			{#if form?.error}
				<div class="p-3 rounded bg-destructive/10 text-destructive text-sm font-medium">
					{form.error}
				</div>
			{/if}

			<div class="space-y-2">
				<Label for="category">Categoría</Label>
				<select
					id="category"
					name="category"
					value={form?.values?.category ?? 'FUEL'}
					class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
					{...invalid(form?.errors, "category")}
				>
					{#each Object.entries(categoryLabels) as [value, label]}
						<option {value}>{label}</option>
					{/each}
				</select>
				<FieldError errors={form?.errors} name="category" />
			</div>

			<div class="space-y-2">
				<Label for="amount">Monto ($)</Label>
				<Input id="amount" name="amount" type="number" step="0.01" min="0" value={form?.values?.amount ?? ""} placeholder="Ej. 45000" required {...invalid(form?.errors, "amount")} />
				<FieldError errors={form?.errors} name="amount" />
			</div>

			<div class="space-y-2">
				<Label for="description">Descripción</Label>
				<Input id="description" name="description" value={form?.values?.description ?? ""} placeholder="Ej. Carga de combustible Camión 1" required {...invalid(form?.errors, "description")} />
				<FieldError errors={form?.errors} name="description" />
			</div>

			<div class="space-y-2">
				<Label for="date">Fecha</Label>
				<Input id="date" name="date" type="date" value={form?.values?.date ?? ""} {...invalid(form?.errors, "date")} />
				<FieldError errors={form?.errors} name="date" />
			</div>

			<Button type="submit" class="w-full" disabled={submitting}>
				<PlusIcon class="mr-2 h-4 w-4" />
				Registrar Gasto
			</Button>
		</form>
	</div>
</div>

<ConfirmDialog
	open={!!confirmation.description}
	title="Confirmar acción"
	description={confirmation.description}
	onconfirm={() => confirmation.answer(true)}
	oncancel={() => confirmation.answer(false)}
/>
