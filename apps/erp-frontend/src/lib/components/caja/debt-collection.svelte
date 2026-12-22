<script lang="ts">
	import { untrack } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { requestKeyFor, type RequestKey } from '$lib/checkout-guards';
	import { validateDebtCollectionAmount, type DebtPaymentMethod } from '$lib/pos-debt';
	import { posService, type DebtClient } from '$lib/services/pos.service';
	import { formatMoney } from '$lib/format-price';
	import DebtClientPicker from './debt-client.svelte';
	import MoneyInput from './money-input.svelte';

	let { sessionId, cajaNumber, selected, requestKey = $bindable(), onclose }: {
		selected?: DebtClient;
		sessionId: string;
		cajaNumber: number;
		requestKey: RequestKey | null;
		onclose: () => void;
	} = $props();

	let picked = $state<DebtClient | null>(null);
	const client = $derived(selected ?? picked);
	let amount = $state('');
	// An unconfirmed collection reopens with its method: retrying it with another one would get a new key and collect twice.
	const methodFor = (next?: DebtClient | null): DebtPaymentMethod => {
		const pending = requestKey ? JSON.parse(requestKey.signature) : null;
		return pending && pending.clientId === next?.id ? pending.method : 'CASH';
	};
	let method = $state<DebtPaymentMethod>(untrack(() => methodFor(selected)));
	const methodLabel = $derived(method === 'QR' ? 'con QR' : 'en efectivo');
	let saving = $state(false);
	let error = $state('');
	let balance = $state<number | null>(null);
	const validation = $derived(validateDebtCollectionAmount(Number(amount), client?.balance ?? 0));

	async function collect() {
		if (!client || !validation.ok || saving || balance !== null) return;
		saving = true;
		error = '';
		const payload = { clientId: client.id, amount: Number(amount), cajaNumber, sessionId, method };
		try {
			requestKey = requestKeyFor(requestKey, payload);
			const result = await posService.collectDebt({ ...payload, clientRequestId: requestKey.id });
			balance = result.balance;
			requestKey = null;
		} catch (err) {
			error = err instanceof Error ? err.message : 'No se pudo confirmar el cobro.';
		} finally {
			saving = false;
		}
	}
</script>

<Dialog.Root bind:open={() => true, (open) => { if (!open && !saving) onclose(); }}>
	<Dialog.Content class="block max-h-[90vh] overflow-y-auto p-6 sm:max-w-md" showCloseButton={!saving}>
		<Dialog.Title class="mb-2 text-lg font-bold">Cobrar deuda</Dialog.Title>
		{#if balance !== null}
			<div role="status" class="space-y-1 rounded-lg bg-green-50 p-4 text-green-800">
				<p>{client?.name} · Cobro {methodLabel} registrado</p>
				<p class="text-xl font-bold">{formatMoney(amount)}</p>
				<p>Saldo pendiente {formatMoney(balance)}</p>
			</div>
			<button class="mt-4 w-full rounded-lg bg-blue-700 py-3 font-semibold text-white" onclick={onclose}>{selected ? 'Volver a la cuenta' : 'Volver a la caja'}</button>
		{:else}
			<Dialog.Description class="mb-4 text-xs text-gray-500">{method === 'QR' ? 'El pago con QR baja la deuda y no suma al efectivo de la caja.' : 'El efectivo ingresa en esta caja sin registrar otra venta.'}</Dialog.Description>
			<form onsubmit={(e) => { e.preventDefault(); collect(); }}>
				<fieldset disabled={saving} class="space-y-3">
					{#if selected}
						<p class="rounded-lg bg-blue-50 p-3 font-medium text-blue-900">{selected.name} · Debe {formatMoney(selected.balance)}</p>
					{:else}
						<DebtClientPicker collecting bind:client={() => picked, (next) => { picked = next; amount = ''; method = methodFor(next); error = ''; }} />
					{/if}
					{#if client}
						<div role="group" aria-label="Medio de pago" class="flex gap-1 rounded-lg bg-gray-100 p-1">
							{#each [['CASH', 'Efectivo'], ['QR', 'QR']] as const as [value, label] (value)}
								<button type="button" aria-pressed={method === value} onclick={() => method = value}
									class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {method === value ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}">{label}</button>
							{/each}
						</div>
						<label for="debt-amount" class="block text-xs font-medium text-gray-600">{method === 'QR' ? 'Importe pagado con QR' : 'Efectivo recibido'}</label>
						<div class="flex gap-2">
							<MoneyInput id="debt-amount" required min="0.01" max={client.balance} bind:value={amount} />
							<button type="button" class="rounded-lg bg-blue-50 px-4 font-semibold text-blue-700"
								onclick={() => amount = String(client?.balance)}>Total</button>
						</div>
						{#if validation.ok}
							<p class="text-sm">Saldo restante {formatMoney(validation.nextBalance)}</p>
						{:else if amount}
							<p class="text-xs text-red-700">{validation.message}</p>
						{/if}
					{/if}
					{#if error}<p role="alert" class="text-sm text-red-700">{error}</p>{/if}
					<button type="submit" disabled={!validation.ok} class="w-full rounded-lg bg-green-600 py-3 font-bold text-white hover:bg-green-700 disabled:opacity-40">
						{saving ? 'Registrando…' : `Confirmar cobro ${methodLabel}`}
					</button>
				</fieldset>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
