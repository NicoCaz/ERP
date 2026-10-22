<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import { posService, type SessionSummary } from '$lib/services/pos.service';
	import { formatMoney, formatTime } from '$lib/format-price';
	import { MOVEMENT_LABELS } from '$lib/labels';
	import MoneyInput from './money-input.svelte';

	// El padre lo monta con {#if}: cada apertura arranca limpia y carga el resumen.
	type Props = {
		channel: 'LOCAL' | 'DISTRIBUIDORA';
		cajaNumber?: number;
		onclose: () => void;
		onclosed: () => void;
	};

	let { channel, cajaNumber = 1, onclose, onclosed }: Props = $props();

	let closeSummary = $state<SessionSummary | null>(null);
	let closingCashInput = $state('');
	let closeError = $state('');
	let isLoadingSummary = $state(true);

	async function loadSummary() {
		closeSummary = await posService.getSessionSummary(channel, cajaNumber).catch(() => null);
		isLoadingSummary = false;
	}
	void loadSummary();

	async function closeSession() {
		const amount = parseFloat(closingCashInput);
		if (isNaN(amount) || amount < 0) {
			closeError = 'Ingresá un monto válido.';
			return;
		}
		closeError = '';
		try {
			await posService.closeCashSession({ closingCash: amount, channel, cajaNumber });
			onclosed();
		} catch (err) {
			closeError = err instanceof Error ? err.message : 'Error al cerrar la caja.';
		}
	}
</script>

{#snippet row(label: string, value: string | number, valueClass = '')}
	<div class="flex justify-between">
		<span class="text-gray-500">{label}</span><span class={valueClass}>{value}</span>
	</div>
{/snippet}

<Dialog.Root open onOpenChange={(o) => !o && onclose()}>
	<Dialog.Content class="block p-6 sm:max-w-md">
		<Dialog.Title class="mb-4 text-lg font-bold">Cerrar Caja</Dialog.Title>
		{#if isLoadingSummary}
			<p class="py-4 text-center text-sm text-gray-400">Cargando resumen...</p>
		{:else if closeSummary}
			<div class="mb-4 space-y-2 rounded-lg bg-gray-50 p-4 text-sm">
				{@render row('Apertura', formatTime(closeSummary.openedAt))}
				{@render row('Ventas realizadas', closeSummary.salesCount, 'font-medium')}
				{#if (closeSummary.minoristaCount ?? 0) > 0 || (closeSummary.mayoristaCount ?? 0) > 0}
					<div class="rounded bg-white/80 px-2.5 py-1.5 text-xs text-gray-600 space-y-1 border border-gray-200">
						<div class="flex justify-between">
							<span>· Minorista ({closeSummary.minoristaCount ?? 0})</span>
							<span class="font-medium text-gray-900">{formatMoney(closeSummary.minoristaTotal ?? 0)}</span>
						</div>
						<div class="flex justify-between">
							<span>· Mayorista ({closeSummary.mayoristaCount ?? 0})</span>
							<span class="font-medium text-gray-900">{formatMoney(closeSummary.mayoristaTotal ?? 0)}</span>
						</div>
					</div>
				{/if}
				{@render row('Total vendido', formatMoney(closeSummary.salesTotal), 'font-medium')}
				<div class="border-t pt-2"></div>
				{@render row('Efectivo inicial', formatMoney(closeSummary.openingCash))}
				{@render row('Cobros en efectivo', formatMoney(closeSummary.totalCash))}
				{@render row('Cobros con tarjeta', formatMoney(closeSummary.totalCard))}
				{#if closeSummary.totalQr > 0}{@render row('Cobros con QR', formatMoney(closeSummary.totalQr))}{/if}
				{#if closeSummary.totalTransfer > 0}{@render row('Transferencias', formatMoney(closeSummary.totalTransfer))}{/if}
				{#if closeSummary.totalAccount > 0}{@render row('Cuenta corriente', formatMoney(closeSummary.totalAccount))}{/if}
				{@render row('Retiros / pagos', `−${formatMoney(closeSummary.totalWithdrawn ?? 0)}`, 'text-red-700')}
				<div class="border-t pt-2"></div>
				<div class="flex justify-between text-base font-bold">
					<span>Efectivo esperado</span><span>{formatMoney(closeSummary.expectedCash)}</span>
				</div>
			</div>
			{#if closeSummary.movements?.some((m) => m.status === 'ACTIVE')}
				<div class="mb-4 max-h-32 overflow-y-auto rounded-lg border p-2 text-xs space-y-1">
					{#each closeSummary.movements.filter((m) => m.status === 'ACTIVE') as mov (mov.id)}
						<div class="flex justify-between gap-2">
							<span class="truncate text-gray-600"
								>{MOVEMENT_LABELS[mov.type]}{#if mov.payee}
									· {mov.payee}{/if} · {mov.description}</span
							>
							<span class="shrink-0 font-medium">−{formatMoney(mov.amount)}</span>
						</div>
					{/each}
				</div>
			{/if}
		{/if}
		<div>
			<label for="close-cash" class="mb-1 block text-xs font-medium text-gray-500">Efectivo contado</label>
			<MoneyInput
				id="close-cash"
				min="0"
				bind:value={closingCashInput}
				class="py-3 text-lg font-bold focus:ring-2 focus:ring-blue-200"
				onkeydown={(e) => e.key === 'Enter' && closeSession()}
			/>
			{#if closeSummary && closingCashInput}
				{@const diff = parseFloat(closingCashInput) - closeSummary.expectedCash}
				{#if Math.abs(diff) > 0.01}
					<p class="mt-2 text-sm font-medium {diff > 0 ? 'text-blue-600' : 'text-red-600'}">
						{diff > 0 ? `Sobrante: ${formatMoney(diff)}` : `Faltante: ${formatMoney(Math.abs(diff))}`}
					</p>
				{:else}
					<p class="mt-2 text-sm font-medium text-green-600">Cuadra perfecto</p>
				{/if}
			{/if}
		</div>
		{#if closeError}
			<div class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{closeError}</div>
		{/if}
		<div class="mt-4 flex gap-2">
			<button
				onclick={onclose}
				class="flex-1 rounded-lg bg-gray-100 py-3 text-sm font-medium text-gray-700 hover:bg-gray-200 transition-colors"
				>Cancelar</button
			>
			<button
				onclick={closeSession}
				class="flex-1 rounded-lg bg-red-600 py-3 text-sm font-semibold text-white hover:bg-red-700 transition-colors"
				>Cerrar Caja</button
			>
		</div>
	</Dialog.Content>
</Dialog.Root>
