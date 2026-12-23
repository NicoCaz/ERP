<script lang="ts">
	import ConfirmDialog from '$lib/components/confirm-dialog.svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import { posService, type CashMovement, type CashMovementType } from '$lib/services/pos.service';
	import type { MovementVoucher } from '$lib/cash-voucher';
	import { formatMoney } from '$lib/format-price';
	import { MOVEMENT_LABELS } from '$lib/labels';
	import { ALREADY_SAVED, SubmitKey } from '$lib/submit-key';
	import MoneyInput from './money-input.svelte';

	// El padre lo monta con {#if}: cada apertura arranca limpia y carga los movimientos.
	type Props = {
		channel: 'LOCAL' | 'DISTRIBUIDORA';
		cajaNumber?: number;
		accent?: 'blue' | 'amber';
		cashierName?: string | null;
		onvoucher?: (voucher: MovementVoucher) => void;
		onclose: () => void;
	};

	let {
		channel,
		cajaNumber = 1,
		accent = 'blue',
		cashierName = null,
		onvoucher,
		onclose
	}: Props = $props();

	const focusRing = $derived(
		accent === 'amber'
			? 'focus:border-amber-500 focus:outline-none'
			: 'focus:border-blue-500 focus:outline-none'
	);
	const primaryBtn = $derived(
		accent === 'amber'
			? 'bg-amber-700 hover:bg-amber-800'
			: 'bg-blue-700 hover:bg-blue-800'
	);

	const MOVEMENT_TYPES = Object.keys(MOVEMENT_LABELS) as CashMovementType[];
	const PLACEHOLDERS: Record<CashMovementType, string> = {
		SALARY: 'Ej: jornal del sábado',
		SUPPLIER: 'Ej: Distribuidora X — factura 123',
		WITHDRAWAL: 'Ej: Pase a caja fuerte / banco'
	};

	let movementType = $state<CashMovementType>('WITHDRAWAL');
	let movementAmount = $state('');
	let movementDescription = $state('');
	let employees = $state<string[]>([]);
	let movementPayee = $state('');
	let movementPerson = $state('');
	let movementError = $state('');
	let isSavingMovement = $state(false);
	const submitKey = new SubmitKey();
	let isLoadingSummary = $state(true);
	let pinnedSessionId = $state<string>();
	let summaryError = $state(false);
	const cannotSubmit = $derived(isSavingMovement || isLoadingSummary || summaryError || !pinnedSessionId);
	let pendingCancel = $state<CashMovement | null>(null);
	let cancellingId = $state<string | null>(null);
	let movements = $state<CashMovement[]>([]);
	let movementExpectedCash = $state<number | null>(null);

	async function load() {
		isLoadingSummary = true;
		try {
			const summary = await posService.getSessionSummary(channel, cajaNumber).catch(() => null);
			summaryError = !summary?.sessionId;
			if (summary?.sessionId) {
				if (pinnedSessionId && pinnedSessionId !== summary.sessionId) {
					movementError = 'Cambió el turno de caja. Revisá los datos y volvé a registrar el movimiento en el turno actual.';
				}
				pinnedSessionId = summary.sessionId;
			}
			movements = summary?.movements ?? [];
			employees = summary?.employees ?? [];
			if (!employees.includes(movementPayee)) {
				movementPayee = employees[0] ?? '';
			}
			movementExpectedCash = summary?.expectedCash ?? null;
		} finally {
			isLoadingSummary = false;
		}
	}
	void load();

	async function submitMovement() {
		if (cannotSubmit) return;
		const amount = parseFloat(movementAmount);
		if (isNaN(amount) || amount <= 0) {
			movementError = 'Ingresá un monto válido.';
			return;
		}
		const person = movementPerson.trim();
		if (movementType === 'SALARY' && !movementPayee) {
			movementError = 'No hay empleados activos. Cargalos en Gastos → Pagos a Empleados.';
			return;
		}
		if (movementType === 'WITHDRAWAL' && person.length < 2) {
			movementError = 'Indicá quién retira el dinero.';
			return;
		}
		if (movementDescription.trim().length < 3) {
			movementError = 'Indicá el motivo de la extracción.';
			return;
		}
		isSavingMovement = true;
		movementError = '';
		try {
			const movement = {
				sessionId: pinnedSessionId,
				channel,
				type: movementType,
				amount,
				description: movementDescription,
				payee: movementType === 'SALARY' ? movementPayee : person || undefined,
				cajaNumber
			};
			const created = await posService.createCashMovement({ ...movement, submitKey: submitKey.keyFor(movement) });
			submitKey.release();
			movementAmount = '';
			movementDescription = '';
			movementPerson = '';
			if (onvoucher) {
				onvoucher({
					id: created.id,
					type: created.type,
					amount: Number(created.amount),
					description: created.description,
					payee: created.payee,
					createdAt: created.createdAt,
					channel,
					cajaNumber,
					registeredBy: created.registeredBy ?? cashierName ?? null,
					expectedCashBefore: created.expectedCashBefore,
					expectedCashAfter: created.expectedCashAfter,
					currentExpectedCash: created.expectedCashAfter,
					isReprint: false
				});
				return;
			}
			await load();
		} catch (err) {
			movementError = err instanceof Error ? err.message : 'Error al registrar el movimiento.';
			// The user was told it is saved: sending the same data again is on purpose.
			if (movementError === ALREADY_SAVED) submitKey.release();
			await load();
		} finally {
			isSavingMovement = false;
		}
	}

	function reprintMovement(mov: CashMovement) {
		onvoucher?.({
			id: mov.id,
			type: mov.type,
			amount: Number(mov.amount),
			description: mov.description,
			payee: mov.payee,
			createdAt: mov.createdAt,
			channel,
			cajaNumber,
			registeredBy: cashierName ?? null,
			expectedCashBefore: null,
			expectedCashAfter: null,
			currentExpectedCash: movementExpectedCash,
			isReprint: true
		});
	}

	async function cancelMovement(id: string) {
		if (cancellingId) return;
		cancellingId = id;
		try {
			await posService.cancelCashMovement(id);
			await load();
		} catch (err) {
			movementError = err instanceof Error ? err.message : 'No se pudo anular.';
		} finally {
			cancellingId = null;
			pendingCancel = null;
		}
	}
</script>

<Dialog.Root open onOpenChange={(o) => !o && onclose()}>
	<Dialog.Content class="block p-6 sm:max-w-md">
		<Dialog.Title class="mb-4 text-lg font-bold">Sacar plata de caja</Dialog.Title>
		{#if isLoadingSummary}
			<p role="status">Cargando turno de caja...</p>
		{:else if summaryError}
			<div role="alert" class="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
				No se pudo verificar un turno de caja activo.
				<button type="button" class="underline" onclick={load}>Reintentar carga</button>
			</div>
		{:else if movementExpectedCash !== null}
			<p class="mb-3 text-xs text-gray-500">
				Efectivo ahora en caja: <span class="font-semibold text-gray-800"
					>{formatMoney(movementExpectedCash)}</span
				>
			</p>
		{/if}
		<div class="mb-4 flex gap-1 rounded-lg bg-gray-100 p-1">
			{#each MOVEMENT_TYPES as type (type)}
				<button
					onclick={() => {
						movementType = type;
					}}
					class="flex-1 rounded-md py-2 text-xs font-medium transition-colors {movementType === type
						? 'bg-white shadow text-gray-900'
						: 'text-gray-500 hover:text-gray-700'}">{MOVEMENT_LABELS[type]}</button
				>
			{/each}
		</div>
		<div class="space-y-3">
			{#if movementType === 'SALARY'}
				<div>
					<label for="mov-payee" class="mb-1 block text-xs font-medium text-gray-500">Empleado</label>
					{#if isLoadingSummary && employees.length === 0}
						<p class="rounded-lg border px-3 py-2.5 text-sm text-gray-400">Cargando empleados...</p>
					{:else if employees.length === 0}
						<p class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
							No hay empleados activos. Cargalos desde Gastos → Pagos a Empleados.
						</p>
					{:else}
						<select
							id="mov-payee"
							bind:value={movementPayee}
							class="w-full rounded-lg border px-3 py-2.5 text-sm {focusRing}"
						>
							{#each employees as emp}
								<option value={emp}>{emp}</option>
							{/each}
						</select>
					{/if}
				</div>
			{:else}
				<div>
					<label for="mov-person" class="mb-1 block text-xs font-medium text-gray-500">
						{movementType === 'WITHDRAWAL' ? 'Quién retira *' : 'Proveedor / Receptor (opcional)'}
					</label>
					<input
						id="mov-person"
						type="text"
						bind:value={movementPerson}
						placeholder={movementType === 'WITHDRAWAL' ? 'Ej: Cacho / Marisol' : 'Ej: Distribuidora X'}
						class="w-full rounded-lg border px-3 py-2 text-sm {focusRing}"
					/>
				</div>
			{/if}
			<div>
				<label for="mov-desc" class="mb-1 block text-xs font-medium text-gray-500">Motivo *</label>
				<input
					id="mov-desc"
					type="text"
					bind:value={movementDescription}
					placeholder={PLACEHOLDERS[movementType]}
					class="w-full rounded-lg border px-3 py-2 text-sm {focusRing}"
				/>
			</div>
			<div>
				<label for="mov-amount" class="mb-1 block text-xs font-medium text-gray-500">Monto ($)</label>
				<MoneyInput
					id="mov-amount"
					min="0.01"
					bind:value={movementAmount}
					class={focusRing}
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							submitMovement();
						}
					}}
				/>
			</div>
		</div>
		{#if movementError}
			<div class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{movementError}</div>
		{/if}
		<button
			onclick={submitMovement}
			disabled={cannotSubmit}
			class="mt-4 w-full rounded-lg {primaryBtn} py-3 text-sm font-semibold text-white disabled:opacity-40 transition-colors"
		>
			{isSavingMovement ? 'Registrando...' : 'Registrar'}
		</button>
		{#if movements.length > 0}
			<div class="mt-4 max-h-40 overflow-y-auto border-t pt-3 space-y-1.5">
				<p class="mb-1 text-[11px] font-medium uppercase tracking-wide text-gray-400">
					Hoy en esta caja
				</p>
				{#each movements as mov (mov.id)}
					<div
						class="flex items-start justify-between gap-2 text-xs {mov.status === 'CANCELLED'
							? 'text-gray-400 line-through'
							: 'text-gray-700'}"
					>
						<div class="min-w-0">
							<span class="font-medium">{MOVEMENT_LABELS[mov.type]}</span>
							{#if mov.payee}
								<span class="text-gray-800"> · {mov.payee}</span>
							{/if}
							<span class="text-gray-500"> · {mov.description}</span>
						</div>
						<div class="flex shrink-0 items-center gap-2">
							<span class="font-medium">−{formatMoney(mov.amount)}</span>
							{#if mov.status === 'ACTIVE'}
								{#if onvoucher}
									<button
										onclick={() => reprintMovement(mov)}
										class="text-blue-600 hover:text-blue-800"
										title="Imprimir vale">Vale</button
									>
								{/if}
								<button
									disabled={!!cancellingId || isLoadingSummary || isSavingMovement}
									onclick={() => (pendingCancel = mov)}
									class="text-red-500 hover:text-red-700"
									title="Anular">Anular</button
								>
							{/if}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>

{#if pendingCancel}
	{@const mov = pendingCancel}
	<ConfirmDialog
		open
		title="¿Anular movimiento?"
		description={`${MOVEMENT_LABELS[mov.type]}${mov.payee ? ' · ' + mov.payee : ''} · ${formatMoney(mov.amount)}`}
		confirmLabel="Anular"
		loading={!!cancellingId}
		onconfirm={() => cancelMovement(mov.id)}
		oncancel={() => (pendingCancel = null)}
	/>
{/if}
