<script lang="ts">
	import { CASH_EMPLOYEES } from '$lib/cash-employees';
	import {
		posService,
		type CashMovement,
		type CashMovementType
	} from '$lib/services/pos.service';

	type Props = {
		open: boolean;
		channel: 'LOCAL' | 'DISTRIBUIDORA';
		token?: string;
		accent?: 'blue' | 'amber';
		onclose: () => void;
	};

	let { open, channel, token, accent = 'blue', onclose }: Props = $props();

	const opts = $derived({ token });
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

	const MOVEMENT_LABELS: Record<CashMovementType, string> = {
		WITHDRAWAL: 'Retiro',
		SUPPLIER: 'Proveedor',
		SALARY: 'Sueldo'
	};

	let movementType = $state<CashMovementType>('WITHDRAWAL');
	let movementAmount = $state('');
	let movementDescription = $state('');
	let movementPayee = $state<(typeof CASH_EMPLOYEES)[number]>(CASH_EMPLOYEES[0]);
	let movementError = $state('');
	let isSavingMovement = $state(false);
	let movements = $state<CashMovement[]>([]);
	let movementExpectedCash = $state<number | null>(null);

	let didOpen = $state(false);

	$effect(() => {
		if (open && !didOpen) {
			didOpen = true;
			movementError = '';
			movementAmount = '';
			movementDescription = '';
			movementPayee = CASH_EMPLOYEES[0];
			movementType = 'WITHDRAWAL';
			void load();
		}
		if (!open) didOpen = false;
	});

	async function load() {
		try {
			const [list, summary] = await Promise.all([
				posService.listCashMovements(channel, opts),
				posService.getSessionSummary(channel, opts)
			]);
			movements = list.movements;
			movementExpectedCash = summary?.expectedCash ?? null;
		} catch {
			movements = [];
			movementExpectedCash = null;
		}
	}

	async function submitMovement() {
		const amount = parseFloat(movementAmount);
		if (isNaN(amount) || amount <= 0) {
			movementError = 'Ingresá un monto válido.';
			return;
		}
		if (movementDescription.trim().length < 3) {
			movementError = 'Indicá el motivo de la extracción.';
			return;
		}
		isSavingMovement = true;
		movementError = '';
		try {
			await posService.createCashMovement(
				{
					channel,
					type: movementType,
					amount,
					description: movementDescription,
					payee: movementType === 'SALARY' ? movementPayee : undefined
				},
				opts
			);
			await load();
			movementAmount = '';
			movementDescription = '';
		} catch (err) {
			movementError = err instanceof Error ? err.message : 'Error al registrar el movimiento.';
		} finally {
			isSavingMovement = false;
		}
	}

	async function cancelMovement(id: string) {
		try {
			await posService.cancelCashMovement(id, opts);
			await load();
		} catch (err) {
			movementError = err instanceof Error ? err.message : 'No se pudo anular.';
		}
	}

	function formatMoney(value: string | number | null | undefined): string {
		return Number(value ?? 0).toLocaleString('es-AR', {
			minimumFractionDigits: 2,
			maximumFractionDigits: 2
		});
	}

	function motivoPlaceholder(type: CashMovementType): string {
		switch (type) {
			case 'SALARY':
				return 'Ej: jornal del sábado';
			case 'SUPPLIER':
				return 'Ej: Distribuidora X — factura 123';
			case 'WITHDRAWAL':
				return 'Ej: Retiro Marisol / banco';
			default: {
				const _exhaustive: never = type;
				return _exhaustive;
			}
		}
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
				<h3 class="text-lg font-bold">Sacar plata de caja</h3>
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
			{#if movementExpectedCash !== null}
				<p class="mb-3 text-xs text-gray-500">
					Efectivo ahora en caja: <span class="font-semibold text-gray-800"
						>${formatMoney(movementExpectedCash)}</span
					>
				</p>
			{/if}
			<div class="mb-4 flex gap-1 rounded-lg bg-gray-100 p-1">
				<button
					onclick={() => {
						movementType = 'WITHDRAWAL';
					}}
					class="flex-1 rounded-md py-2 text-xs font-medium transition-colors {movementType ===
					'WITHDRAWAL'
						? 'bg-white shadow text-gray-900'
						: 'text-gray-500 hover:text-gray-700'}">Retiro</button
				>
				<button
					onclick={() => {
						movementType = 'SUPPLIER';
					}}
					class="flex-1 rounded-md py-2 text-xs font-medium transition-colors {movementType ===
					'SUPPLIER'
						? 'bg-white shadow text-gray-900'
						: 'text-gray-500 hover:text-gray-700'}">Proveedor</button
				>
				<button
					onclick={() => {
						movementType = 'SALARY';
					}}
					class="flex-1 rounded-md py-2 text-xs font-medium transition-colors {movementType === 'SALARY'
						? 'bg-white shadow text-gray-900'
						: 'text-gray-500 hover:text-gray-700'}">Sueldo</button
				>
			</div>
			<div class="space-y-3">
				{#if movementType === 'SALARY'}
					<div>
						<label for="mov-payee" class="mb-1 block text-xs font-medium text-gray-500">Empleado</label>
						<select
							id="mov-payee"
							bind:value={movementPayee}
							class="w-full rounded-lg border px-3 py-2.5 text-sm {focusRing}"
						>
							{#each CASH_EMPLOYEES as emp}
								<option value={emp}>{emp}</option>
							{/each}
						</select>
					</div>
				{/if}
				<div>
					<label for="mov-desc" class="mb-1 block text-xs font-medium text-gray-500">Motivo *</label>
					<input
						id="mov-desc"
						type="text"
						bind:value={movementDescription}
						placeholder={motivoPlaceholder(movementType)}
						class="w-full rounded-lg border px-3 py-2 text-sm {focusRing}"
					/>
				</div>
				<div>
					<label for="mov-amount" class="mb-1 block text-xs font-medium text-gray-500">Monto ($)</label>
					<div class="relative">
						<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
							>$</span
						>
						<input
							id="mov-amount"
							type="number"
							step="0.01"
							min="0.01"
							bind:value={movementAmount}
							placeholder="0.00"
							class="w-full rounded-lg border py-2.5 pl-8 pr-4 text-sm {focusRing}"
							onkeydown={(e) => {
								if (e.key === 'Enter') {
									e.preventDefault();
									submitMovement();
								}
							}}
						/>
					</div>
				</div>
			</div>
			{#if movementError}
				<div class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{movementError}</div>
			{/if}
			<button
				onclick={submitMovement}
				disabled={isSavingMovement}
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
								{#if mov.type === 'SALARY' && mov.payee}
									<span class="text-gray-800"> · {mov.payee}</span>
								{/if}
								<span class="text-gray-500"> · {mov.description}</span>
							</div>
							<div class="flex shrink-0 items-center gap-2">
								<span class="font-medium">−${formatMoney(mov.amount)}</span>
								{#if mov.status === 'ACTIVE'}
									<button
										onclick={() => cancelMovement(mov.id)}
										class="text-red-500 hover:text-red-700"
										title="Anular">Anular</button
									>
								{/if}
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>
{/if}
