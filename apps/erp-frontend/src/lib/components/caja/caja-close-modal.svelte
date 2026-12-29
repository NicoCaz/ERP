<script lang="ts">
	import { untrack } from 'svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { posService, type SessionSummary } from '$lib/services/pos.service';
	import { formatMoney, formatTime } from '$lib/format-price';
	import { MOVEMENT_LABELS } from '$lib/labels';
	import MoneyInput from './money-input.svelte';
	import CheckCircleIcon from '@lucide/svelte/icons/circle-check';
	import AlertTriangleIcon from '@lucide/svelte/icons/triangle-alert';
	import CalculatorIcon from '@lucide/svelte/icons/calculator';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';

	// El padre lo monta con {#if}: cada apertura arranca limpia y carga el resumen.
	type Props = {
		channel: 'LOCAL' | 'DISTRIBUIDORA';
		cajaNumber?: number;
		initialSessionId?: string;
		onclose: () => void;
		onclosed: () => void;
	};

	let { channel, cajaNumber = 1, initialSessionId, onclose, onclosed }: Props = $props();

	let pinnedSessionId: string | undefined = untrack(() => initialSessionId);
	let closeSummary = $state<SessionSummary | null>(null);
	let closingCashInput = $state('');
	let step = $state<'count' | 'review'>('count');
	let summaryError = $state(false);
	let closeError = $state('');
	let isLoadingSummary = $state(true);
	let isClosing = $state(false);

	// Modo asistente contador de billetes
	let showBillCounter = $state(false);
	let showDetails = $state(false);
	const BILL_DENOMINATIONS = [20000, 10000, 2000, 1000, 500, 200, 100];
	let billCounts = $state<Record<number, number>>({
		20000: 0,
		10000: 0,
		2000: 0,
		1000: 0,
		500: 0,
		200: 0,
		100: 0
	});

	function updateFromBillCounter() {
		const total = Object.entries(billCounts).reduce((acc, [denom, count]) => {
			return acc + Number(denom) * (Number(count) || 0);
		}, 0);
		closingCashInput = total > 0 ? total.toString() : '';
	}

	function resetBillCounter() {
		billCounts = { 20000: 0, 10000: 0, 2000: 0, 1000: 0, 500: 0, 200: 0, 100: 0 };
		closingCashInput = '';
	}

	async function loadSummary() {
		isLoadingSummary = true;
		closeSummary = await posService.getSessionSummary(channel, cajaNumber).catch(() => null);
		if (closeSummary?.sessionId) {
			if (pinnedSessionId && pinnedSessionId !== closeSummary.sessionId) {
				resetBillCounter();
				step = 'count';
				closeError = 'La sesión anterior ya cerró y hay un turno nuevo abierto. Volvé a contar el efectivo del turno actual.';
			}
			pinnedSessionId = closeSummary.sessionId;
		}
		summaryError = !closeSummary;
		isLoadingSummary = false;
	}
	void loadSummary();

	async function closeSession() {
		if (isClosing || isLoadingSummary) return;
		const amount = Number(closingCashInput);
		if (!String(closingCashInput ?? "").trim() || !Number.isFinite(amount) || amount < 0) {
			closeError = 'Por favor ingresá el total de efectivo que contaste.';
			return;
		}
		if (step === 'count') {
			closeError = '';
			step = 'review';
			return;
		}
		isClosing = true;
		closeError = '';
		try {
			await posService.closeCashSession({
				closingCash: amount, channel, cajaNumber,
				sessionId: pinnedSessionId, expectedCash: closeSummary?.expectedCash
			});
			onclosed();
		} catch (err) {
			closeError = err instanceof Error ? err.message : 'Error al cerrar la caja.';
			await loadSummary();
		} finally {
			isClosing = false;
		}
	}
</script>

{#snippet row(label: string, value: string | number, valueClass = '')}
	<div class="flex justify-between py-0.5">
		<span class="text-gray-500">{label}</span><span class={valueClass}>{value}</span>
	</div>
{/snippet}

<Dialog.Root open onOpenChange={(o) => !o && onclose()}>
	<Dialog.Content class="block max-h-[90vh] overflow-y-auto p-5 sm:max-w-lg">
		<div class="mb-4 flex items-center justify-between border-b pb-3">
			<div>
				<Dialog.Title class="text-xl font-black text-gray-900">Arqueo y Cierre de Caja</Dialog.Title>
				<p class="text-xs text-gray-500">Comprobá el dinero físico antes de cerrar el turno.</p>
			</div>
			{#if closeSummary}
				<span class="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
					Apertura: {formatTime(closeSummary.openedAt)}
				</span>
			{/if}
		</div>

		{#if isLoadingSummary}
			<p class="py-12 text-center text-base text-gray-500 animate-pulse">Cargando cuentas de la caja...</p>
		{:else if summaryError}
			<div role="alert" class="mb-3 rounded bg-red-50 p-3 text-red-700">
				No se pudo cargar el resumen. Podés cerrar solo con el efectivo contado.
				<button disabled={isClosing} class="underline" onclick={loadSummary}>Reintentar carga</button>
			</div>
		{/if}

		{#if step === 'review' && closeSummary && !isLoadingSummary}
			<!-- TARJETA PRINCIPAL: EL NÚMERO CLAVE QUE BUSCA -->
			<div class="mb-4 rounded-xl border-2 border-blue-100 bg-blue-50/40 p-4 text-center">
				<span class="text-xs font-bold uppercase tracking-wider text-blue-900/70">
					Efectivo que tiene que haber en el cajón
				</span>
				<div class="mt-1 text-3xl sm:text-4xl font-black tracking-tight text-blue-700">
					{formatMoney(closeSummary.expectedCash)}
				</div>
				<p class="mt-1 text-xs text-gray-500">
					Inicio {formatMoney(closeSummary.openingCash)} + Ventas en efectivo {formatMoney(closeSummary.totalCash)}
					{#if closeSummary.totalDebtCollected > 0}
						+ Cobros de deuda en efectivo {formatMoney(closeSummary.totalDebtCollected)}
					{/if}
					− Retiros {formatMoney(closeSummary.totalWithdrawn ?? 0)}
				</p>
				{#if closeSummary.totalAccount > 0}
					<p class="mt-2 text-xs font-semibold text-amber-800">Ventas en cuenta corriente {formatMoney(closeSummary.totalAccount)} · fuera del efectivo</p>
				{/if}
				{#if closeSummary.totalDebtQr > 0}
					<p class="mt-2 text-xs font-semibold text-gray-600">Cobros de deuda con QR {formatMoney(closeSummary.totalDebtQr)} · fuera del efectivo</p>
				{/if}
			</div>

			{#if channel === 'LOCAL' && closeSummary.containerMovements?.length}
				<section class="mb-4 rounded-lg border bg-white p-3 text-sm">
					<h3 class="font-semibold">Envases · neto del turno</h3>
					<p class="mb-2 text-xs text-gray-600">Entregas (+) y devoluciones (−). No modifican el efectivo ni la diferencia de caja.</p>
					{#each closeSummary.containerMovements as item}
						{@render row(`${item.kind === 'BOTTLE' ? 'Botella' : 'Cajón'} · ${item.label}`, `${item.quantity > 0 ? '+' : ''}${item.quantity}`, 'font-semibold tabular-nums')}
					{/each}
				</section>
			{/if}

			<!-- ACCORDION CON DETALLE (POR SI QUIERE CHEQUEAR OTRA COSA) -->
			<div class="mb-4 rounded-lg border bg-gray-50/70 overflow-hidden text-sm">
				<button
					type="button"
					onclick={() => (showDetails = !showDetails)}
					class="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-100/80 transition-colors"
				>
					<span>Ver detalle de cobros y retiros</span>
					{#if showDetails}
						<ChevronUpIcon class="size-4 text-gray-500" />
					{:else}
						<ChevronDownIcon class="size-4 text-gray-500" />
					{/if}
				</button>

				{#if showDetails}
					<div class="border-t px-3.5 py-2.5 space-y-1.5 text-xs bg-white">
						{@render row('Ventas totales realizadas', `${closeSummary.salesCount} tickets (${formatMoney(closeSummary.salesTotal)})`)}
						<div class="border-t my-1"></div>
						{@render row('Ventas en efectivo', formatMoney(closeSummary.totalCash), 'font-bold text-gray-900')}
						{#if closeSummary.totalDebtCollected > 0}{@render row('Cobros de deuda en efectivo', formatMoney(closeSummary.totalDebtCollected), 'font-bold text-green-700')}{/if}
						{#if closeSummary.totalDebtQr > 0}{@render row('Cobros de deuda con QR', formatMoney(closeSummary.totalDebtQr))}{/if}
						{@render row('Cobrado con Tarjeta', formatMoney(closeSummary.totalCard))}
						{#if closeSummary.totalQr > 0}{@render row('Cobrado con QR / MP', formatMoney(closeSummary.totalQr))}{/if}
						{#if closeSummary.totalTransfer > 0}{@render row('Transferencias', formatMoney(closeSummary.totalTransfer))}{/if}
						{#if closeSummary.totalAccount > 0}{@render row('Ventas en cuenta corriente', formatMoney(closeSummary.totalAccount), 'text-amber-700')}{/if}
						{#if (closeSummary.totalWithdrawn ?? 0) > 0}
							{@render row('Retiros de caja / Pagos', `−${formatMoney(closeSummary.totalWithdrawn ?? 0)}`, 'font-semibold text-rose-600')}
						{/if}

						{#if closeSummary.movements?.some((m) => m.status === 'ACTIVE')}
							<div class="mt-2 rounded border bg-gray-50 p-2 space-y-1">
								<span class="block text-[11px] font-bold uppercase text-gray-500">Retiros registrados:</span>
								{#each closeSummary.movements.filter((m) => m.status === 'ACTIVE') as mov (mov.id)}
									<div class="flex justify-between text-[11px]">
										<span class="text-gray-600">{MOVEMENT_LABELS[mov.type]}{#if mov.payee} · {mov.payee}{/if} ({mov.description})</span>
										<span class="font-bold text-rose-600">−{formatMoney(mov.amount)}</span>
									</div>
								{/each}
							</div>
						{/if}
					</div>
				{/if}
			</div>

		{/if}

		{#if step === 'count'}
			<!-- INGRESO DEL EFECTIVO CONTADO -->
			<div class="rounded-xl border p-4 bg-white shadow-xs">
				<div class="flex items-center justify-between mb-2">
					<label for="close-cash" class="text-sm font-bold text-gray-800">
						¿Cuánto efectivo contaste en el cajón?
					</label>
					<button
						type="button"
						onclick={() => (showBillCounter = !showBillCounter)}
						class="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 px-2.5 py-1 rounded-md transition-colors"
					>
						<CalculatorIcon class="size-3.5" />
						{showBillCounter ? 'Ocultar contador' : 'Ayuda para contar billetes'}
					</button>
				</div>

				{#if showBillCounter}
					<!-- ASISTENTE CONTADOR DE BILLETES -->
					<div class="mb-3 rounded-lg border border-blue-200 bg-blue-50/30 p-3">
						<div class="flex justify-between items-center mb-2">
							<span class="text-xs font-bold text-gray-700">Contador por billete:</span>
							<button type="button" onclick={resetBillCounter} class="text-[11px] text-gray-500 hover:text-red-600 underline">
								Limpiar
							</button>
						</div>
						<div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
							{#each BILL_DENOMINATIONS as denom (denom)}
								<div class="flex items-center justify-between gap-1 rounded bg-white px-2 py-1.5 border text-xs">
									<span class="font-bold text-gray-700">${denom.toLocaleString('es-AR')}:</span>
									<input
										type="number"
										min="0"
										step="1"
										placeholder="0"
										bind:value={billCounts[denom]}
										oninput={() => queueMicrotask(updateFromBillCounter)}
										class="w-14 text-right font-bold border-b border-gray-300 focus:border-blue-500 focus:outline-none"
									/>
								</div>
							{/each}
						</div>
					</div>
				{/if}

				<MoneyInput
					id="close-cash"
					min="0"
					placeholder="$ 0"
					bind:value={closingCashInput}
					class="py-3 text-2xl font-black text-center text-gray-900 border-2 focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
					onkeydown={(e) => e.key === 'Enter' && closeSession()}
				/>

			</div>
		{:else}
			<div class="rounded-xl border p-4">
				<strong>Contado: {formatMoney(Number(closingCashInput))}</strong>
				{#if closeSummary && !isLoadingSummary}
					{@const counted = Number(closingCashInput)}
					{@const diffCents = Math.round(counted * 100) - Math.round(closeSummary.expectedCash * 100)}
					<div class="mt-3">
						{#if diffCents === 0}
							<div class="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-800">
								<CheckCircleIcon class="size-6 text-emerald-600 shrink-0" />
								<div>
									<p class="font-black text-base">¡Caja perfecta!</p>
									<p class="text-xs text-emerald-700">El dinero contado coincide exacto con lo registrado.</p>
								</div>
							</div>
						{:else if diffCents < 0}
							<div class="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-rose-800">
								<AlertTriangleIcon class="size-6 text-rose-600 shrink-0" />
								<div>
									<p class="font-black text-base">Faltan {formatMoney(-diffCents / 100)} en el cajón</p>
									<p class="text-xs text-rose-700">
										Revisá si pagaste algún gasto, flete o retiro que no quedó anotado.
									</p>
								</div>
							</div>
						{:else}
							<div class="flex items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3.5 text-blue-800">
								<CheckCircleIcon class="size-6 text-blue-600 shrink-0" />
								<div>
									<p class="font-black text-base">Sobran {formatMoney(diffCents / 100)} en el cajón</p>
									<p class="text-xs text-blue-700">Tenés más efectivo físico que el teórico registrado.</p>
								</div>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/if}

		{#if closeError}
			<div class="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700 border border-red-200">
				{closeError}
			</div>
		{/if}

		<div class="mt-5 flex gap-2.5">
			<button
				type="button"
				disabled={isClosing}
				onclick={() => step === 'count' ? onclose() : (step = 'count')}
				class="flex-1 rounded-xl bg-gray-100 py-3 text-sm font-bold text-gray-700 hover:bg-gray-200 transition-colors"
			>
				{step === 'count' ? 'Volver a la venta' : 'Corregir conteo'}
			</button>
			<button
				type="button"
				onclick={closeSession}
				disabled={isClosing || isLoadingSummary}
				class="flex-1 rounded-xl bg-red-600 py-3 text-base font-black text-white hover:bg-red-700 transition-colors shadow-sm disabled:opacity-40"
			>
				{step === 'count' ? 'Revisar arqueo' : isClosing ? 'Cerrando...' : 'Confirmar Cierre de Caja'}
			</button>
		</div>
	</Dialog.Content>
</Dialog.Root>
