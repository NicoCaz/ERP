<script lang="ts">
	import { formatDate, formatMoney } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';
	import type { summarizeDay } from '$lib/day-report';

	type Props = {
		data: {
			date: string;
			summary: ReturnType<typeof summarizeDay>;
			settings: { businessName: string; address?: string | null; phone?: string | null };
		};
		/** "Caja Local", "Caja Distribuidora", "Backoffice". */
		label: string;
		back: string;
	};

	let { data, label, back }: Props = $props();
	const { settings, summary } = $derived(data);

	// Efectivo, tarjeta y QR van siempre; transferencia y cuenta corriente solo si hubo.
	const ALWAYS = ['CASH', 'CARD', 'QR'];
	const methods = $derived(
		Object.keys(PAYMENT_LABELS).filter((m) => ALWAYS.includes(m) || summary.byMethod[m] > 0)
	);
</script>

<!-- Mismo molde que el ticket de venta (caja-ticket): sale por la misma impresora. -->
<div class="flex flex-1 justify-center bg-gray-100 overflow-y-auto py-6 px-4 print:block print:bg-white print:py-0">
	<div class="w-full max-w-sm my-auto pb-4">
		<form class="mb-3 print:hidden">
			<label for="summary-date" class="mb-1 block text-xs font-medium text-gray-500">Día</label>
			<input id="summary-date" type="date" name="date" value={data.date}
				onchange={(e) => e.currentTarget.form?.requestSubmit()}
				class="w-full rounded-lg border bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
		</form>
		<div
			id="ticket-print"
			class="rounded-xl border bg-white p-6 shadow-lg print:shadow-none print:border-none print:p-2 print:rounded-none"
		>
			<div class="mb-4 text-center">
				<h3 class="text-lg font-bold">{settings.businessName}</h3>
				{#if settings.address}<p class="text-xs text-gray-500">{settings.address}</p>{/if}
				{#if settings.phone}<p class="text-xs text-gray-500">Tel: {settings.phone}</p>{/if}
			</div>
			<div class="border-t border-dashed pt-3 text-xs">
				<p class="mb-2 font-bold">Resumen del día {formatDate(data.date, 'UTC')}</p>
				<div class="flex justify-between">
					<span>{label}</span><span>{summary.count} ventas</span>
				</div>
			</div>
			{#if summary.byTier}
				<div class="mt-3 border-t border-dashed pt-3 text-xs space-y-1">
					<div class="flex justify-between">
						<span class="text-gray-600">Minorista ({summary.byTier.minorista.count})</span>
						<span class="font-medium">{formatMoney(summary.byTier.minorista.charged)}</span>
					</div>
					<div class="flex justify-between">
						<span class="text-gray-600">Mayorista ({summary.byTier.mayorista.count})</span>
						<span class="font-medium">{formatMoney(summary.byTier.mayorista.charged)}</span>
					</div>
				</div>
			{/if}
			<div class="mt-3 border-t border-dashed pt-3">
				{#each methods as m (m)}
					<div class="flex justify-between text-xs mt-1">
						<span>{PAYMENT_LABELS[m]}</span><span>{formatMoney(summary.byMethod[m] ?? 0)}</span>
					</div>
				{/each}
			</div>
			<div class="mt-3 border-t border-dashed pt-3">
				<div class="flex justify-between text-base font-bold">
					<span>TOTAL</span><span>{formatMoney(summary.charged)}</span>
				</div>
				{#if summary.surcharge > 0}
					<p class="text-right text-[10px] text-gray-500">incluye recargo tarjeta {formatMoney(summary.surcharge)}</p>
				{/if}
			</div>
		</div>
		<div class="sticky bottom-2 z-10 mt-4 flex gap-2 print:hidden bg-gray-100/95 backdrop-blur p-1 rounded-lg">
			<a href={back} class="flex-1 rounded-lg bg-gray-200 py-3 text-center text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors shadow-xs">Volver</a>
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
