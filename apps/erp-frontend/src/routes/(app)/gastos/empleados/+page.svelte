<script lang="ts">
	import type { SubmitFunction } from '@sveltejs/kit';
	import { enhance } from '$app/forms';
	import * as Table from '$lib/components/ui/table/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import PageHeader from '$lib/components/page-header.svelte';
	import { mergeEmployeeFilterOptions } from '$lib/cash-employees';
	import { formatDateTime, formatMoney } from '$lib/format-price';
	import { page } from '$app/state';
	import SearchForm from '$lib/components/search-form.svelte';
	import SortHeader from '$lib/components/sort-header.svelte';
	import { listParams } from '$lib/list-params';
	import { matchesQuery, sortRows } from '$lib/table-sort';

	let { data, form } = $props();

	const CHANNEL_LABEL: Record<string, string> = {
		LOCAL: 'Caja local',
		DISTRIBUIDORA: 'Caja mayorista'
	};

	type Payment = (typeof data.payments)[number];
	const channelLabel = (p: Payment) => CHANNEL_LABEL[p.cashSession.channel] ?? p.cashSession.channel;
	const SORTS: Record<string, (p: Payment) => unknown> = {
		date: (p) => p.createdAt,
		payee: (p) => p.payee,
		description: (p) => p.description,
		channel: channelLabel,
		amount: (p) => p.amount
	};
	const lp = $derived(listParams(page.url));
	const payments = $derived(
		sortRows(
			data.payments.filter((p) => matchesQuery(lp.q, p.payee, p.description, channelLabel(p))),
			Object.hasOwn(SORTS, lp.order) ? SORTS[lp.order] : undefined,
			lp.sort
		)
	);

	let editingId = $state<string | null>(null);
	let editingName = $state('');

	const grandTotal = $derived(data.totals.reduce((sum, t) => sum + t.total, 0));

	const filterOptions = $derived(
		mergeEmployeeFilterOptions(
			data.employees,
			data.totals.map((t) => t.payee)
		)
	);

	const summaryCards = $derived.by(() => {
		const totalsMap = new Map(data.totals.map((t) => [t.payee, t.total]));
		const activeNames = data.employees.filter((e) => e.isActive).map((e) => e.name);
		const extraWithTotals = data.totals
			.map((t) => t.payee)
			.filter((name) => !activeNames.includes(name) && (totalsMap.get(name) ?? 0) > 0);
		return [...activeNames, ...extraWithTotals].map((name) => ({
			name,
			total: totalsMap.get(name) ?? 0
		}));
	});

	function startEdit(id: string, currentName: string) {
		editingId = id;
		editingName = currentName;
	}

	function cancelEdit() {
		editingId = null;
		editingName = '';
	}

	let submitting = $state(false);
	const submit: SubmitFunction = ({ cancel, action }) => {
		if (submitting) return cancel();
		submitting = true;
		return async ({ update, result }) => {
			try {
				await update();
				if (action.search === '?/rename' && (result.type === 'success' || result.type === 'redirect')) cancelEdit();
			} finally {
				submitting = false;
			}
		};
	};
</script>

<PageHeader title="Pagos a empleados" description="Sueldos diarios sacados de caja.">
	<div class="text-right">
		<p class="text-sm text-muted-foreground">Total filtrado</p>
		<p class="text-2xl font-bold">{formatMoney(grandTotal)}</p>
	</div>
</PageHeader>

{#if summaryCards.length > 0}
	<div class="mb-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
		{#each summaryCards as card (card.name)}
			<div class="rounded-md border bg-card p-4">
				<p class="text-sm text-muted-foreground">{card.name}</p>
				<p class="text-xl font-bold">{formatMoney(card.total)}</p>
			</div>
		{/each}
	</div>
{/if}

<div class="mb-6 rounded-md border bg-card p-4">
	<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
		<div>
			<h2 class="text-sm font-semibold">Empleados habilitados en caja</h2>
			<p class="text-xs text-muted-foreground">
				Agregá, renombrá o desactivá empleados. Renombrar también corrige los pagos anteriores.
			</p>
		</div>
	</div>

	<form
		method="POST"
		action="?/create"
		use:enhance={submit}
		class="mb-4 flex flex-wrap items-end gap-2"
	>
		<div class="min-w-[220px] flex-1 sm:max-w-xs">
			<label for="new-employee" class="mb-1 block text-xs text-muted-foreground">
				Nuevo empleado
			</label>
			<Input
				id="new-employee"
				name="name"
				placeholder="Ej: Tomás o Prueba"
				value={form?.createName ?? ''}
				required
			/>
		</div>
		<Button type="submit" disabled={submitting}>Agregar</Button>
	</form>

	{#if form?.employeeError}
		<div class="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
			{form.employeeError}
		</div>
	{/if}

	<div class="divide-y rounded-md border">
		{#each data.employees as emp (emp.id)}
			<div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
				{#if editingId === emp.id}
					<form
						method="POST"
						action="?/rename"
						use:enhance={submit}
						class="flex flex-1 flex-wrap items-center gap-2"
					>
						<input type="hidden" name="id" value={emp.id} />
						<Input
							name="name"
							bind:value={editingName}
							class="h-8 max-w-xs"
							required
						/>
						<Button type="submit" disabled={submitting} size="sm">Guardar</Button>
						<Button type="button" size="sm" variant="ghost" onclick={cancelEdit}>
							Cancelar
						</Button>
					</form>
				{:else}
					<div class="flex items-center gap-2">
						<span class="text-sm font-medium {emp.isActive ? '' : 'text-muted-foreground line-through'}">
							{emp.name}
						</span>
						{#if !emp.isActive}
							<Badge variant="secondary">Inactivo</Badge>
						{/if}
					</div>
					<div class="flex items-center gap-2">
						<Button
							type="button"
							size="sm"
							variant="outline"
							onclick={() => startEdit(emp.id, emp.name)}
						>
							Renombrar
						</Button>
						<form method="POST" action="?/toggle" use:enhance={submit}>
							<input type="hidden" name="id" value={emp.id} />
							<input type="hidden" name="isActive" value={emp.isActive ? 'false' : 'true'} />
							<Button type="submit" disabled={submitting} size="sm" variant="ghost">
								{emp.isActive ? 'Desactivar' : 'Reactivar'}
							</Button>
						</form>
					</div>
				{/if}
			</div>
		{:else}
			<p class="px-3 py-4 text-center text-sm text-muted-foreground">
				Todavía no hay empleados cargados.
			</p>
		{/each}
	</div>
</div>

<form method="GET" class="mb-4 flex flex-wrap items-end gap-3">
	<div>
		<label for="from" class="mb-1 block text-xs text-muted-foreground">Desde</label>
		<Input id="from" type="date" name="from" value={data.from} />
	</div>
	<div>
		<label for="to" class="mb-1 block text-xs text-muted-foreground">Hasta</label>
		<Input id="to" type="date" name="to" value={data.to} />
	</div>
	<div>
		<label for="payee" class="mb-1 block text-xs text-muted-foreground">Empleado</label>
		<select
			id="payee"
			name="payee"
			value={data.payee}
			class="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm"
		>
			<option value="">Todos</option>
			{#each filterOptions as emp}
				<option value={emp}>{emp}</option>
			{/each}
		</select>
	</div>
	<Button type="submit">Filtrar</Button>
</form>

<SearchForm
	placeholder="Buscar por empleado, motivo o caja..."
	total={payments.length}
	noun="pago"
	preserveParams={['from', 'to', 'payee']}
/>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head><SortHeader label="Fecha" column="date" /></Table.Head>
				<Table.Head><SortHeader label="Empleado" column="payee" /></Table.Head>
				<Table.Head><SortHeader label="Motivo" column="description" /></Table.Head>
				<Table.Head><SortHeader label="Caja" column="channel" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Monto" column="amount" /></Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each payments as pay}
				<Table.Row>
					<Table.Cell>{formatDateTime(pay.createdAt)}</Table.Cell>
					<Table.Cell class="font-medium">{pay.payee ?? '—'}</Table.Cell>
					<Table.Cell class="max-w-md truncate">{pay.description}</Table.Cell>
					<Table.Cell>
						<Badge variant="secondary">{CHANNEL_LABEL[pay.cashSession.channel] ?? pay.cashSession.channel}</Badge>
					</Table.Cell>
					<Table.Cell class="text-right font-medium">{formatMoney(pay.amount)}</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={5} class="h-24 text-center">No hay pagos registrados.</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>
