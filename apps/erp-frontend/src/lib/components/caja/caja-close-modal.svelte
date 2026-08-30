<script lang="ts">
	import { posService, type SessionSummary } from '$lib/services/pos.service';

	type Props = {
		open: boolean;
		channel: 'LOCAL' | 'DISTRIBUIDORA';
		token?: string;
		onclose: () => void;
		onclosed: () => void;
	};

	let { open, channel, token, onclose, onclosed }: Props = $props();
	const opts = $derived({ token });

	const MOVEMENT_LABELS = {
		WITHDRAWAL: 'Retiro',
		SUPPLIER: 'Proveedor',
		SALARY: 'Sueldo'
	} as const;

	let closeSummary = $state<SessionSummary | null>(null);
	let closingCashInput = $state('');
	let closeError = $state('');
	let isLoadingSummary = $state(false);

	let didOpen = $state(false);

	$effect(() => {
		if (open && !didOpen) {
			didOpen = true;
			closeError = '';
			closingCashInput = '';
			isLoadingSummary = true;
			void posService
				.getSessionSummary(channel, opts)
				.then((s) => {
					closeSummary = s;
				})
				.catch(() => {
					closeSummary = null;
				})
				.finally(() => {
					isLoadingSummary = false;
				});
		}
		if (!open) didOpen = false;
	});

	async function closeSession() {
		const amount = parseFloat(closingCashInput);
		if (isNaN(amount) || amount < 0) {
			closeError = 'Ingresá un monto válido.';
			return;
		}
		closeError = '';
		try {
			await posService.closeCashSession({ closingCash: amount, channel }, opts);
			onclosed();
		} catch (err) {
			closeError = err instanceof Error ? err.message : 'Error al cerrar la caja.';
		}
	}

	function formatMoney(value: string | number | null | undefined): string {
		return Number(value ?? 0).toLocaleString('es-AR', {
			minimumFractionDigits: 2,
			maximumFractionDigits: 2
		});
	}

	function formatTime(iso: string | Date): string {
		return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
	}
</script>

{#if open}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 print:hidden"
		role="dialog"
		aria-modal="true"
		onclick={(e) => {
			if (e.target === e.currentTarget) onclose();
		}}
		onkeydown={(e) => {
			if (e.key === 'Escape') onclose();
		}}
	>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" onclick={(e) => e.stopPropagation()}>
			<div class="mb-4 flex items-center justify-between">
				<h3 class="text-lg font-bold">Cerrar Caja</h3>
				<button onclick={onclose} class="text-gray-400 hover:text-gray-600" aria-label="Cerrar">
					<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"
						><path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M6 18L18 6M6 6l12 12"
						/></svg
					>
				</button>
			</div>
			{#if isLoadingSummary}
				<p class="py-4 text-center text-sm text-gray-400">Cargando resumen...</p>
			{:else if closeSummary}
				<div class="mb-4 space-y-2 rounded-lg bg-gray-50 p-4 text-sm">
					<div class="flex justify-between">
						<span class="text-gray-500">Apertura</span><span>{formatTime(closeSummary.openedAt)}</span>
					</div>
					<div class="flex justify-between">
						<span class="text-gray-500">Ventas realizadas</span><span class="font-medium"
							>{closeSummary.salesCount}</span
						>
					</div>
					<div class="flex justify-between">
						<span class="text-gray-500">Total vendido</span><span class="font-medium"
							>${formatMoney(closeSummary.salesTotal)}</span
						>
					</div>
					<div class="border-t pt-2"></div>
					<div class="flex justify-between">
						<span class="text-gray-500">Efectivo inicial</span><span
							>${formatMoney(closeSummary.openingCash)}</span
						>
					</div>
					<div class="flex justify-between">
						<span class="text-gray-500">Cobros en efectivo</span><span
							>${formatMoney(closeSummary.totalCash)}</span
						>
					</div>
					<div class="flex justify-between">
						<span class="text-gray-500">Cobros con tarjeta</span><span
							>${formatMoney(closeSummary.totalCard)}</span
						>
					</div>
					{#if closeSummary.totalQr > 0}
						<div class="flex justify-between">
							<span class="text-gray-500">Cobros con QR</span><span
								>${formatMoney(closeSummary.totalQr)}</span
							>
						</div>
					{/if}
					{#if closeSummary.totalTransfer > 0}
						<div class="flex justify-between">
							<span class="text-gray-500">Transferencias</span><span
								>${formatMoney(closeSummary.totalTransfer)}</span
							>
						</div>
					{/if}
					{#if closeSummary.totalAccount > 0}
						<div class="flex justify-between">
							<span class="text-gray-500">Cuenta corriente</span><span
								>${formatMoney(closeSummary.totalAccount)}</span
							>
						</div>
					{/if}
					<div class="flex justify-between">
						<span class="text-gray-500">Retiros / pagos</span><span class="text-red-700"
							>−${formatMoney(closeSummary.totalWithdrawn ?? 0)}</span
						>
					</div>
					<div class="border-t pt-2"></div>
					<div class="flex justify-between text-base font-bold">
						<span>Efectivo esperado</span><span>${formatMoney(closeSummary.expectedCash)}</span>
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
								<span class="shrink-0 font-medium">−${formatMoney(mov.amount)}</span>
							</div>
						{/each}
					</div>
				{/if}
			{/if}
			<div>
				<label for="close-cash" class="mb-1 block text-xs font-medium text-gray-500"
					>Efectivo contado</label
				>
				<div class="relative">
					<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
						>$</span
					>
					<input
						id="close-cash"
						type="number"
						step="0.01"
						min="0"
						bind:value={closingCashInput}
						class="w-full rounded-lg border py-3 pl-8 pr-4 text-lg font-bold focus:border-blue-500 focus:ring-2 focus:ring-blue-200 focus:outline-none"
						placeholder="0.00"
						onkeydown={(e) => e.key === 'Enter' && closeSession()}
					/>
				</div>
				{#if closeSummary && closingCashInput}
					{@const diff = parseFloat(closingCashInput) - closeSummary.expectedCash}
					{#if Math.abs(diff) > 0.01}
						<p class="mt-2 text-sm font-medium {diff > 0 ? 'text-blue-600' : 'text-red-600'}">
							{diff > 0
								? `Sobrante: $${formatMoney(diff)}`
								: `Faltante: $${formatMoney(Math.abs(diff))}`}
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
		</div>
	</div>
{/if}
