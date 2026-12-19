<script lang="ts">
	import { posService, type DebtClient } from '$lib/services/pos.service';
	import { formatMoney } from '$lib/format-price';

	let { client = $bindable(), collecting = false }: {
		client: DebtClient | null;
		collecting?: boolean;
	} = $props();

	let query = $state('');
	let results = $state<DebtClient[]>([]);
	let message = $state('');

	$effect(() => {
		const term = query.trim();
		results = [];
		message = '';
		if (client || (!term && !collecting)) return;
		message = 'Buscando…';
		let active = true;
		const timer = setTimeout(async () => {
			try {
				const found = await posService.searchDebts(term);
				if (!active) return;
				results = collecting ? found.filter((c) => c.balance > 0) : found;
				message = results.length ? '' : collecting ? 'Sin deudas pendientes.' : 'No se encontraron clientes.';
			} catch (err) {
				if (active) message = err instanceof Error ? err.message : 'Error al buscar clientes.';
			}
		}, 200);
		return () => { active = false; clearTimeout(timer); };
	});
</script>

{#if client}
	<div class="flex items-center justify-between gap-2 rounded-lg bg-blue-50 p-3">
		<div>
			<p class="font-semibold text-blue-900">{client.name}</p>
			<p class="text-xs text-blue-700">{client.balance < 0 ? 'A favor' : 'Deuda actual'} {formatMoney(Math.abs(client.balance))}</p>
		</div>
		<button type="button" class="text-xs font-semibold text-blue-700 underline" onclick={() => client = null}>Cambiar</button>
	</div>
{:else}
	<label class="block text-xs font-medium text-gray-600">
		Cliente
		<input type="search" bind:value={query} placeholder="Nombre, alias, razón social o CUIT" autocomplete="off"
			class="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none" />
	</label>
	{#if message}<p role="status" class="mt-2 text-xs text-gray-600">{message}</p>{/if}
	<div class="max-h-40 divide-y overflow-y-auto">
		{#each results as customer (customer.id)}
			<button type="button" onclick={() => client = customer}
				class="flex w-full justify-between gap-2 px-2 py-2.5 text-left hover:bg-blue-50">
				<span>{customer.name}</span>
				<span class="shrink-0 text-xs tabular-nums text-gray-600">{customer.balance < 0 ? 'A favor' : 'Debe'} {formatMoney(Math.abs(customer.balance))}</span>
			</button>
		{/each}
	</div>
{/if}
