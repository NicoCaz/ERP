<script lang="ts">
	import { formatDate, formatMoney } from '$lib/format-price';
	import { parseReconciliationAmount } from '$lib/cash-session-guards';
	import { MOVEMENT_LABELS, PAYMENT_LABELS } from '$lib/labels';
	import type { summarizeClosings, summarizeDay } from '$lib/day-report';
	import { todayInArgentina } from '$lib/pos-invoicing';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { tick } from 'svelte';

	type Props = {
		data: {
			from: string;
			to: string;
			source: string;
			withdrawn: number;
			totalDebtCollected?: number;
			totalDebtQr?: number;
			withdrawals: {
				createdAt: Date;
				type: keyof typeof MOVEMENT_LABELS;
				description: string;
				payee: string | null;
				amount: number;
			}[];
			byDay: { date: string; count: number; charged: number }[];
			closings: ReturnType<typeof summarizeClosings>;
			summary: ReturnType<typeof summarizeDay>;
			settings: { businessName: string; address?: string | null; phone?: string | null };
		};
		/** "Caja Local", "Caja Distribuidora", "Backoffice". */
		label: string;
		back: string;
		/** Selector de caja (solo backoffice); las cajas fijan la suya. */
		sources?: { value: string; label: string }[];
		/** Habilita conciliación de cierres (solo backoffice admin). */
		canReconcile?: boolean;
	};

	let { data, label, back, sources, canReconcile = false }: Props = $props();

	let editingSessionId = $state<string | null>(null);
	let reconcileAmount = $state<string | number | null>('');
	let reconcileNote = $state('');
	let reconcileError = $state<string | null>(null);
	let reconcileBusy = $state(false);

	type ClosingRow = ReturnType<typeof summarizeClosings>['rows'][number];

	function openReconcile(c: ClosingRow) {
		if (editingSessionId === c.id) {
			closeReconcile();
			return;
		}
		editingSessionId = c.id;
		reconcileError = null;
		reconcileBusy = false;
		if (c.reconciliationAmount !== null) {
			reconcileAmount = String(c.reconciliationAmount);
			reconcileNote = c.reconciliationNote ?? '';
		} else {
			const suggested = c.rawDiff ? -c.rawDiff : 0;
			reconcileAmount = String(suggested === 0 ? 0 : suggested);
			reconcileNote = '';
		}
	}

	function closeReconcile() {
		editingSessionId = null;
		reconcileError = null;
		reconcileBusy = false;
	}

	function formatSignedMoney(amount: number): string {
		if (Math.abs(amount) < 0.01) return formatMoney(0);
		return amount > 0 ? `+${formatMoney(amount)}` : `-${formatMoney(-amount)}`;
	}

	function previewResult(rawDiff: number, rawInput: string | number | null): string | null {
		const parsed = parseReconciliationAmount(rawInput);
		if (parsed === null) return null;
		const next = Math.round((rawDiff + parsed) * 100) / 100;
		if (Math.abs(next) < 0.01) return 'Resuelto ($0)';
		return next < 0 ? `Queda faltante ${formatMoney(-next)}` : `Queda sobrante ${formatMoney(next)}`;
	}

	// "Solo totales" includes sales and collections. The detail stays on screen.
	let totalsOnly = $state(false);
	async function printTotalsOnly() {
		totalsOnly = true;
		await tick();
		window.print();
		totalsOnly = false;
	}
	const { settings, summary } = $derived(data);

	// Efectivo, tarjeta y QR van siempre; transferencia y cuenta corriente solo si hubo.
	const ALWAYS = ['CASH', 'CARD', 'QR'];
	const salesLabel = (count: number) => `${count} ${count === 1 ? 'venta' : 'ventas'}`;
	const paymentGroups: Record<string, string> = {
		CASH: 'en Efectivo', QR_ACCOUNT: 'con QR / Cuenta', CARD: 'con Tarjeta',
		TRANSFER: 'con Transferencia', MIXED: 'Mixtas', UNSPECIFIED: 'sin forma de pago'
	};
	const tiers = $derived([
		{ label: 'Público', ...summary.byTier.minorista },
		{ label: 'Mayorista', ...summary.byTier.mayorista }
	]);
	const methods = $derived(
		Object.keys(PAYMENT_LABELS).filter((m) => ALWAYS.includes(m) || summary.byMethod[m] > 0)
	);

	// Atajos de rango en hora argentina; conservan la caja elegida.
	const today = todayInArgentina();
	const shift = (iso: string, days: number) =>
		new Date(Date.parse(iso) + days * 864e5).toISOString().slice(0, 10);
	const monthEnd = (iso: string) => {
		const [y, m] = iso.split('-').map(Number);
		return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
	};
	const thisMonth = today.slice(0, 8) + '01';
	const lastMonth = shift(thisMonth, -1).slice(0, 8) + '01';
	const presets = [
		{ label: 'Hoy', from: today, to: today },
		{ label: 'Ayer', from: shift(today, -1), to: shift(today, -1) },
		{ label: 'Este mes', from: thisMonth, to: today },
		{ label: 'Mes pasado', from: lastMonth, to: monthEnd(lastMonth) },
	];
	function rangeHref(from: string, to: string) {
		const q = new URLSearchParams(page.url.searchParams);
		q.delete('date');
		q.set('from', from);
		q.set('to', to);
		return `?${q}`;
	}

	const isRange = $derived(data.from !== data.to);

	// closedAt lo escribe la app (UTC real): se muestra en hora argentina.
	const closedLabel = (d: Date | string) =>
		new Date(d).toLocaleString('es-AR', {
			day: '2-digit',
			month: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZone: 'America/Argentina/Buenos_Aires',
		});

	// ponytail: el createdAt de CashMovement sale del DEFAULT now() de la DB, que en prod
	// corre en hora AR: el valor naive ya es hora argentina, se muestra tal cual (UTC = sin
	// correr). Si se aplica fix/utc-timestamp-defaults, pasar a timeZone AR.
	const wallClock = (d: Date) =>
		d.toLocaleString('es-AR', {
			...(isRange ? { day: '2-digit', month: '2-digit' } : {}),
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZone: 'UTC',
		});
	// Caja local sin selector: el submit del form no debe perder ?caja=.
	const cajaParam = $derived(data.source.startsWith('CAJA_') ? data.source.slice(5) : null);
</script>

<!-- Mismo molde que el ticket de venta (caja-ticket): sale por la misma impresora. -->
<div class="flex flex-1 justify-center bg-gray-100 overflow-y-auto py-6 px-4 print:block print:bg-white print:p-0 print:overflow-visible">
	<div class="w-full max-w-sm print:max-w-none print:my-0 print:pb-0 tabular-nums my-auto pb-4">
		<form class="mb-3 space-y-2 print:hidden">
			{#if sources}
				<label for="summary-caja" class="block text-xs font-medium text-gray-500">Caja</label>
				<select id="summary-caja" name="caja" value={data.source}
					onchange={(e) => e.currentTarget.form?.requestSubmit()}
					class="w-full rounded-lg border bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none">
					{#each sources as s (s.value)}<option value={s.value}>{s.label}</option>{/each}
				</select>
			{:else if cajaParam}
				<input type="hidden" name="caja" value={cajaParam} />
			{/if}
			<div class="grid grid-cols-2 gap-2">
				<div>
					<label for="summary-from" class="mb-1 block text-xs font-medium text-gray-500">Desde</label>
					<input id="summary-from" type="date" name="from" value={data.from} max={today}
						onchange={(e) => e.currentTarget.form?.requestSubmit()}
						class="w-full rounded-lg border bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
				</div>
				<div>
					<label for="summary-to" class="mb-1 block text-xs font-medium text-gray-500">Hasta</label>
					<input id="summary-to" type="date" name="to" value={data.to} min={data.from} max={today}
						onchange={(e) => e.currentTarget.form?.requestSubmit()}
						class="w-full rounded-lg border bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
				</div>
			</div>
			<div class="flex flex-wrap gap-1">
				{#each presets as p (p.label)}
					<a href={rangeHref(p.from, p.to)}
						class="rounded-md border px-2 py-1 text-xs {data.from === p.from && data.to === p.to ? 'border-blue-600 bg-blue-50 text-blue-700' : 'bg-white text-gray-600 hover:bg-gray-50'}">{p.label}</a>
				{/each}
			</div>
		</form>
		<div
			id="ticket-print"
			class="rounded-xl border bg-white p-6 shadow-lg print:shadow-none print:border-none print:px-0.5 print:py-0 print:rounded-none"
		>
			<div class="mb-4 text-center">
				<h3 class="text-lg font-bold">{settings.businessName}</h3>
				{#if settings.address}<p class="text-xs text-gray-500">{settings.address}</p>{/if}
				{#if settings.phone}<p class="text-xs text-gray-500">Tel: {settings.phone}</p>{/if}
			</div>
			<div class="border-t border-dashed pt-3 text-xs">
				{#if isRange}
					<p class="mb-2 font-bold">Resumen del {formatDate(data.from, 'UTC')} al {formatDate(data.to, 'UTC')}</p>
				{:else}
					<p class="mb-2 font-bold">Resumen del día {formatDate(data.from, 'UTC')}</p>
				{/if}
				<div class="flex justify-between">
					<span>{label}</span><span>{salesLabel(summary.count)}</span>
				</div>
			</div>
			{#each tiers as tier (tier.label)}
				<div class="mt-3 border-t border-dashed pt-3 text-xs space-y-2">
					{#each Object.entries(paymentGroups) as [key, name] (key)}
						{@const group = tier.byPaymentGroup[key]}
						{#if group && (key === 'CASH' || key === 'QR_ACCOUNT' || group.count > 0)}
							<div class="space-y-0.5">
								<p class="text-gray-600">{key === 'MIXED' ? `Ventas Mixtas (${tier.label})` : `Venta ${tier.label} ${name}`}</p>
								<div class="flex justify-between gap-2">
									<span>{salesLabel(group.count)}</span><span class="font-medium">{formatMoney(group.charged)}</span>
								</div>
							</div>
						{/if}
					{/each}
					<div class="border-t pt-2 font-bold">
						<p>Subtotal {tier.label}</p>
						<div class="flex justify-between gap-2">
							<span>{salesLabel(tier.count)}</span><span>{formatMoney(tier.charged)}</span>
						</div>
					</div>
				</div>
			{/each}
			<div class="mt-3 border-t border-dashed pt-3">
				<p class="text-xs font-bold">Totales por medio de pago</p>
				{#each methods as m (m)}
					<div class="flex justify-between text-xs mt-1">
						<span>{PAYMENT_LABELS[m]}</span><span>{formatMoney(summary.byMethod[m] ?? 0)}</span>
					</div>
				{/each}
			</div>
			<div class="mt-3 border-t border-dashed pt-3">
				<div class="flex justify-between text-base font-bold">
					<span>TOTAL VENTAS</span><span>{formatMoney(summary.charged)}</span>
				</div>
				{#if summary.byMethod.ACCOUNT > 0}
					<div class="mt-1 flex justify-between text-xs">
						<span>Cobrado por ventas</span><span>{formatMoney(summary.charged - summary.byMethod.ACCOUNT)}</span>
					</div>
				{/if}
				<p class="mt-1 text-xs">{salesLabel(summary.count)}</p>
				{#if summary.surcharge > 0}
					<p class="text-right text-[10px] text-gray-500">incluye recargo tarjeta {formatMoney(summary.surcharge)}</p>
				{/if}
			</div>
			{#if data.totalDebtCollected}
				<div class="mt-3 flex justify-between border-t border-dashed pt-3 text-xs font-bold">
					<span>Cobros de deuda en efectivo</span><span>{formatMoney(data.totalDebtCollected)}</span>
				</div>
			{/if}
			{#if data.totalDebtQr}
				<div class="mt-3 flex justify-between border-t border-dashed pt-3 text-xs font-bold">
					<span>Cobros de deuda con QR</span><span>{formatMoney(data.totalDebtQr)}</span>
				</div>
			{/if}
			<div class={totalsOnly ? 'print:hidden' : ''}>
			<div class="mt-3 border-t border-dashed pt-3 text-xs">
				<div class="flex justify-between">
					<span>Retiros de efectivo</span><span>{formatMoney(data.withdrawn)}</span>
				</div>
				{#each data.withdrawals as m, i (i)}
					<div class="flex justify-between gap-2 text-[11px] text-gray-600">
						<span class="min-w-0 break-words">
							{wallClock(m.createdAt)} · {MOVEMENT_LABELS[m.type]} · {m.description}{m.payee ? ` (${m.payee})` : ''}
						</span>
						<span class="shrink-0">{formatMoney(m.amount)}</span>
					</div>
				{/each}
			</div>
			{#if data.closings.rows.length}
				<div class="mt-3 border-t border-dashed pt-3 text-xs">
					<p class="mb-1 font-bold">Cierres de caja</p>
					{#each data.closings.rows as c (c.id)}
						<div class="mt-2 text-[11px]">
							<div class="flex items-center justify-between gap-2">
								<p>{c.closedAt ? closedLabel(c.closedAt) : 'Caja abierta'}{c.cashier ? ` · ${c.cashier}` : ''}</p>
								{#if canReconcile && c.rawDiff !== null}
									<button
										type="button"
										aria-expanded={editingSessionId === c.id}
										onclick={() => openReconcile(c)}
										class="shrink-0 rounded border border-gray-300 bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-700 hover:bg-blue-50 print:hidden"
									>
										{editingSessionId === c.id ? 'Cerrar' : c.reconciliationAmount !== null ? 'Editar' : 'Conciliar'}
									</button>
								{/if}
							</div>
							{#if c.rawDiff === null}
								<p class="text-gray-600">Abierta, sin contar</p>
							{:else}
								<p class="text-gray-600">
									Esperado {formatMoney(c.expected)} · Contó {formatMoney(c.counted ?? 0)} ·
									<span class="font-bold">
										{c.rawDiff < 0 ? `Faltó ${formatMoney(-c.rawDiff)}` : c.rawDiff > 0 ? `Sobró ${formatMoney(c.rawDiff)}` : 'Justo'}
									</span>
								</p>
								{#if c.reconciliationAmount !== null}
									<div class="mt-0.5 rounded bg-emerald-50/70 px-1.5 py-1 text-[10px] text-gray-700 print:bg-transparent print:px-0">
										<p class="font-semibold text-emerald-800 print:text-black">
											Conciliado {formatSignedMoney(c.reconciliationAmount)} →
											{#if c.diff === 0}
												Resuelto ($0)
											{:else if (c.diff ?? 0) < 0}
												Queda faltante {formatMoney(-(c.diff ?? 0))}
											{:else}
												Queda sobrante {formatMoney(c.diff ?? 0)}
											{/if}
										</p>
										{#if c.reconciliationNote}
											<p class="break-words text-gray-600">
												{c.reconciliationNote}{c.reconciledBy ? ` · ${c.reconciledBy}` : ''}
											</p>
										{/if}
									</div>
								{/if}
								{#if canReconcile && editingSessionId === c.id}
									{@const livePreview = previewResult(c.rawDiff, reconcileAmount)}
									<div class="mt-1.5 rounded-lg border border-blue-200 bg-blue-50/50 p-2.5 print:hidden">
										<form
											method="POST"
											action="?/reconcile"
											use:enhance={() => {
												const submittedSessionId = c.id;
												reconcileBusy = true;
												reconcileError = null;
												return async ({ result, update }) => {
													if (editingSessionId !== submittedSessionId) {
														if (result.type === 'redirect' || result.type === 'success') await update();
														return;
													}
													reconcileBusy = false;
													if (result.type === 'redirect') {
														await update();
														return;
													}
													if (result.type === 'success') {
														await update();
														closeReconcile();
														return;
													}
													if (result.type === 'failure') {
														reconcileError = (result.data as { error?: string } | undefined)?.error ?? 'No se pudo guardar la conciliación.';
														return;
													}
													reconcileError = 'No se pudo guardar la conciliación. Reintentá.';
												};
											}}
											class="space-y-2"
										>
											<input type="hidden" name="sessionId" value={c.id} />
											<div>
												<label for="reconcile-amount-{c.id}" class="mb-0.5 block text-[11px] font-medium text-gray-700">
													Ajuste ($)
												</label>
												<input
													id="reconcile-amount-{c.id}"
													type="number"
													name="amount"
													step="0.01"
													required
													bind:value={reconcileAmount}
													class="w-full rounded border bg-white px-2 py-1 text-xs focus:border-blue-500 focus:outline-none"
												/>
												<p class="mt-0.5 text-[10px] text-gray-500">
													Positivo (+) si apareció efectivo faltante · Negativo (-) si sobraba · 0 si es solo nota.
												</p>
												{#if livePreview}
													<p class="mt-0.5 text-[10px] font-semibold text-blue-800">
														Resultado: {livePreview}
													</p>
												{/if}
											</div>
											<div>
												<label for="reconcile-note-{c.id}" class="mb-0.5 block text-[11px] font-medium text-gray-700">
													Motivo / dónde estaba
												</label>
												<textarea
													id="reconcile-note-{c.id}"
													name="note"
													rows="2"
													required
													minlength="3"
													maxlength="500"
													bind:value={reconcileNote}
													placeholder="Ej: Apareció en fajo de $60.000 que tenía $70.000 en caja fuerte"
													class="w-full rounded border bg-white px-2 py-1 text-xs focus:border-blue-500 focus:outline-none"
												></textarea>
											</div>
											{#if reconcileError}
												<p role="alert" class="text-[11px] font-medium text-red-700">{reconcileError}</p>
											{/if}
											<div class="flex items-center gap-1.5">
												<button
													type="submit"
													disabled={reconcileBusy}
													class="rounded bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
												>
													{reconcileBusy ? 'Guardando...' : 'Guardar'}
												</button>
												<button
													type="button"
													onclick={closeReconcile}
													class="rounded border bg-white px-2 py-1 text-[11px] text-gray-700 hover:bg-gray-50"
												>
													Cancelar
												</button>
											</div>
										</form>
										{#if c.reconciliationAmount !== null}
											<form
												method="POST"
												action="?/clearReconciliation"
												use:enhance={() => {
													const submittedSessionId = c.id;
													reconcileBusy = true;
													reconcileError = null;
													return async ({ result, update }) => {
														if (editingSessionId !== submittedSessionId) {
															if (result.type === 'redirect' || result.type === 'success') await update();
															return;
														}
														reconcileBusy = false;
														if (result.type === 'redirect') {
															await update();
															return;
														}
														if (result.type === 'success') {
															await update();
															closeReconcile();
															return;
														}
														if (result.type === 'failure') {
															reconcileError = (result.data as { error?: string } | undefined)?.error ?? 'No se pudo quitar la conciliación.';
															return;
														}
														reconcileError = 'No se pudo quitar la conciliación. Reintentá.';
													};
												}}
												class="mt-2 border-t border-blue-200/80 pt-1.5"
											>
												<input type="hidden" name="sessionId" value={c.id} />
												<button
													type="submit"
													disabled={reconcileBusy}
													class="text-[10px] font-medium text-red-700 underline hover:text-red-800 disabled:opacity-50"
												>
													Quitar conciliación
												</button>
											</form>
										{/if}
									</div>
								{/if}
							{/if}
						</div>
					{/each}
					<div class="mt-2 flex justify-between font-bold">
						<span>Faltó en total ({data.closings.short.count})</span><span>{formatMoney(data.closings.short.total)}</span>
					</div>
					<div class="flex justify-between font-bold">
						<span>Sobró en total ({data.closings.over.count})</span><span>{formatMoney(data.closings.over.total)}</span>
					</div>
				</div>
			{/if}
			{#if isRange && data.byDay.length}
				<div class="mt-3 border-t border-dashed pt-3 text-xs">
					<p class="mb-1 font-bold">Detalle por día</p>
					{#each data.byDay as d (d.date)}
						<div class="flex justify-between">
							<span>{formatDate(d.date, 'UTC').slice(0, 5)} · {d.count}</span><span>{formatMoney(d.charged)}</span>
						</div>
					{/each}
				</div>
			{/if}
			</div>
		</div>
		<div class="sticky bottom-2 z-10 mt-4 flex gap-2 print:hidden bg-gray-100/95 backdrop-blur p-1 rounded-lg">
			<a href={back} class="flex-1 rounded-lg bg-gray-200 py-3 text-center text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors shadow-xs">Volver</a>
			<button onclick={printTotalsOnly} class="flex-1 rounded-lg bg-blue-100 py-3 text-sm font-semibold text-blue-800 hover:bg-blue-200 transition-colors shadow-xs">Imprimir solo totales</button>
			<!-- svelte-ignore a11y_autofocus -->
			<button autofocus onclick={() => window.print()} class="flex-1 rounded-lg bg-blue-700 py-3 text-sm font-semibold text-white hover:bg-blue-800 transition-colors shadow-xs">Imprimir (Enter)</button>
		</div>
	</div>
</div>

<style>
	/* Se imprime desde la caja o desde el backoffice: afuera todo el marco del layout. */
	@media print {
		:global(body) { background: white !important; }
		:global(header), :global([data-slot='sidebar']) { display: none !important; }
		:global(main) { overflow: visible !important; display: block !important; }
	}
</style>
