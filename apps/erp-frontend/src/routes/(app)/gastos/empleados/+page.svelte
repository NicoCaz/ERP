<script lang="ts">
	import * as Table from '$lib/components/ui/table/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import PageHeader from '$lib/components/page-header.svelte';
	import { CASH_EMPLOYEES } from '$lib/cash-employees';
	import { formatDateTime, formatMoney } from '$lib/format-price';

	let { data } = $props();

	const CHANNEL_LABEL: Record<string, string> = {
		LOCAL: 'Caja local',
		DISTRIBUIDORA: 'Caja mayorista'
	};

	const grandTotal = $derived(data.totals.reduce((sum, t) => sum + t.total, 0));
</script>

<PageHeader title="Pagos a empleados" description="Sueldos diarios sacados de caja (Maxi, Nico, Gero).">
	<div class="text-right">
		<p class="text-sm text-muted-foreground">Total filtrado</p>
		<p class="text-2xl font-bold">{formatMoney(grandTotal)}</p>
	</div>
</PageHeader>

<div class="mb-6 grid gap-3 sm:grid-cols-3">
	{#each CASH_EMPLOYEES as emp}
		{@const row = data.totals.find((t) => t.payee === emp)}
		<div class="rounded-md border bg-card p-4">
			<p class="text-sm text-muted-foreground">{emp}</p>
			<p class="text-xl font-bold">{formatMoney(row?.total ?? 0)}</p>
		</div>
	{/each}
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
			{#each CASH_EMPLOYEES as emp}
				<option value={emp}>{emp}</option>
			{/each}
		</select>
	</div>
	<Button type="submit">Filtrar</Button>
</form>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Fecha</Table.Head>
				<Table.Head>Empleado</Table.Head>
				<Table.Head>Motivo</Table.Head>
				<Table.Head>Caja</Table.Head>
				<Table.Head class="text-right">Monto</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.payments as pay}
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
