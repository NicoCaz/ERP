<script lang="ts">
	import type { PageData } from './$types';
	import { formatDate, formatMoney } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';

	let { data }: { data: PageData } = $props();
	const { settings, summary } = $derived(data);

	// Efectivo, tarjeta y QR van siempre; transferencia y cuenta corriente (distribuidora) solo si hubo.
	const ALWAYS = ['CASH', 'CARD', 'QR'];
	const methods = $derived(
		Object.keys(PAYMENT_LABELS).filter((m) => ALWAYS.includes(m) || summary.byMethod[m] > 0)
	);
</script>

<!-- Mismo molde que el ticket de venta (caja-ticket): sale por la misma impresora. -->
<div class="flex flex-1 items-center justify-center bg-gray-100">
	<div class="w-full max-w-sm">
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
				<p class="mb-2 font-bold text-gray-600">Resumen del día {formatDate(data.date, 'UTC')}</p>
				<div class="flex justify-between text-gray-600">
					<span>Cajas</span><span>Local + Distribuidora</span>
				</div>
				<div class="flex justify-between text-gray-600 mt-1">
					<span>Ventas</span><span>{summary.count}</span>
				</div>
			</div>
			<div class="mt-3 border-t border-dashed pt-3">
				{#each methods as m (m)}
					<div class="flex justify-between text-xs text-gray-600 mt-1">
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
		<div class="mt-4 flex gap-2 print:hidden">
			<a href="/caja" class="flex-1 rounded-lg bg-gray-200 py-3 text-center text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors">Volver</a>
			<!-- svelte-ignore a11y_autofocus -->
			<button autofocus onclick={() => window.print()} class="flex-1 rounded-lg bg-blue-700 py-3 text-sm font-semibold text-white hover:bg-blue-800 transition-colors">Imprimir (Enter)</button>
		</div>
	</div>
</div>
