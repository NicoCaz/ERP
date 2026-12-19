<script lang="ts">
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import { formatMoney } from '$lib/format-price';
	import {
		formatMovementWallClock,
		voucherCode,
		voucherTitle,
		type MovementVoucher
	} from '$lib/cash-voucher';

	type Props = {
		settings: { businessName: string; address?: string | null; phone?: string | null };
		voucher: MovementVoucher;
		accent?: 'blue' | 'amber';
		onclose: () => void;
	};

	let { settings, voucher, accent = 'blue', onclose }: Props = $props();

	const primaryBtn = $derived(
		accent === 'amber'
			? 'bg-amber-700 hover:bg-amber-800'
			: 'bg-blue-700 hover:bg-blue-800'
	);

	const channelLabel = $derived(
		voucher.channel === 'DISTRIBUIDORA'
			? 'Caja Distribuidora'
			: `Caja Local #${voucher.cajaNumber}`
	);

	const payeeLabel = $derived(
		voucher.type === 'SALARY'
			? 'Empleado'
			: voucher.type === 'SUPPLIER'
				? 'Destinatario'
				: 'Retira'
	);

	const amountHeading = $derived(
		voucher.type === 'WITHDRAWAL' ? 'MONTO RETIRADO' : 'MONTO ENTREGADO'
	);

	const beforeLabel = $derived(
		voucher.type === 'WITHDRAWAL' ? 'En caja antes del retiro' : 'En caja antes'
	);

	const hasExactSnapshot = $derived(
		!voucher.isReprint &&
			voucher.expectedCashBefore !== null &&
			voucher.expectedCashAfter !== null
	);
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			e.preventDefault();
			onclose();
		}
	}}
/>

<div
	class="flex flex-1 justify-center bg-gray-100 overflow-y-auto p-4 md:py-8 print:block print:bg-white print:p-0 print:overflow-visible"
>
	<div class="w-full max-w-sm my-auto pb-4 print:max-w-none print:my-0 print:pb-0">
		<div class="mb-3 flex gap-2 print:hidden">
			<!-- svelte-ignore a11y_autofocus -->
			<button
				autofocus
				onclick={() => window.print()}
				class="flex items-center justify-center gap-1.5 flex-1 rounded-lg {primaryBtn} py-2.5 text-sm font-semibold text-white transition-colors shadow-xs"
			>
				<PrinterIcon class="h-4 w-4" />
				Imprimir (Enter)
			</button>
			<button
				onclick={onclose}
				class="flex-1 rounded-lg bg-gray-200 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors shadow-xs"
			>
				Volver a Caja (Esc)
			</button>
		</div>

		<div
			id="ticket-print"
			class="rounded-xl border bg-white p-6 shadow-lg print:shadow-none print:border-none print:px-0.5 print:py-0 print:rounded-none"
		>
			<div class="text-center">
				<h3 class="text-base font-bold leading-tight">{settings.businessName}</h3>
				{#if settings.address}<p class="text-[11px] text-gray-500">{settings.address}</p>{/if}
				{#if settings.phone}<p class="text-[11px] text-gray-500">Tel: {settings.phone}</p>{/if}
			</div>

			<div class="mt-3 border-y-2 border-gray-900 py-1.5 text-center">
				<p class="text-sm font-extrabold tracking-wider">{voucherTitle(voucher.type)}</p>
				{#if voucher.isReprint}
					<p class="text-[10px] font-bold tracking-widest uppercase text-gray-600">
						REIMPRESIÓN
					</p>
				{/if}
			</div>

			<div class="mt-2.5 flex justify-between text-[11px] text-gray-600">
				<span>{channelLabel}</span>
				<span class="font-mono font-semibold">{voucherCode(voucher.id)}</span>
			</div>
			<p class="mt-0.5 text-[11px] text-gray-600">
				Fecha y hora: <span class="font-semibold text-gray-900"
					>{formatMovementWallClock(voucher.createdAt)}</span
				>
			</p>

			<div class="mt-3 rounded-lg border-2 border-dashed border-gray-800 px-3 py-3 text-center">
				<p class="text-[10px] font-bold tracking-widest text-gray-600">{amountHeading}</p>
				<p class="mt-0.5 text-2xl font-extrabold tabular-nums text-gray-900">
					{formatMoney(voucher.amount)}
				</p>
			</div>

			<div class="mt-3 space-y-1.5 border-t border-dashed pt-3 text-xs">
				{#if voucher.payee}
					<div class="flex justify-between gap-3">
						<span class="shrink-0 text-gray-500">{payeeLabel}</span>
						<span class="text-right font-bold text-gray-900 break-words">{voucher.payee}</span>
					</div>
				{/if}
				<div class="flex justify-between gap-3">
					<span class="shrink-0 text-gray-500">Motivo</span>
					<span class="text-right font-medium text-gray-900 break-words"
						>{voucher.description}</span
					>
				</div>
				{#if voucher.registeredBy}
					<div class="flex justify-between gap-3">
						<span class="shrink-0 text-gray-500">Registró</span>
						<span class="text-right text-gray-800">{voucher.registeredBy}</span>
					</div>
				{/if}
			</div>

			{#if hasExactSnapshot || voucher.currentExpectedCash !== null}
				<div class="mt-3 border-t border-dashed pt-3 text-xs">
					<p class="mb-1.5 text-[10px] font-bold tracking-wider uppercase text-gray-600">
						Control de efectivo en caja
					</p>
					{#if hasExactSnapshot}
						<div class="space-y-1">
							<div class="flex justify-between gap-2 text-gray-700">
								<span>{beforeLabel}</span>
								<span class="tabular-nums font-medium"
									>{formatMoney(voucher.expectedCashBefore)}</span
								>
							</div>
							<div class="flex justify-between gap-2 text-gray-700">
								<span>Este movimiento</span>
								<span class="tabular-nums font-medium">−{formatMoney(voucher.amount)}</span>
							</div>
							<div
								class="mt-1.5 flex justify-between gap-2 border-t border-gray-300 pt-1.5 text-sm font-bold text-gray-900"
							>
								<span>Debería quedar en caja</span>
								<span class="tabular-nums">{formatMoney(voucher.expectedCashAfter)}</span>
							</div>
						</div>
					{:else}
						<div class="flex justify-between gap-2 font-bold text-gray-900">
							<span>Esperado en caja (actual)</span>
							<span class="tabular-nums">{formatMoney(voucher.currentExpectedCash)}</span>
						</div>
						<p class="mt-0.5 text-[10px] text-gray-500">Saldo al momento de reimprimir</p>
					{/if}
				</div>
			{/if}

			<div class="mt-8 border-t border-dashed border-gray-400 pt-1.5 text-center">
				<p class="text-[11px] font-medium text-gray-600">Firma y aclaración</p>
			</div>

			<p class="mt-3 text-center text-[10px] text-gray-400">
				Constancia interna de caja — Documento no fiscal
			</p>
		</div>

		<div
			class="sticky bottom-2 z-10 mt-4 flex gap-2 print:hidden bg-gray-100/95 backdrop-blur p-1 rounded-lg"
		>
			<button
				onclick={() => window.print()}
				class="flex items-center justify-center gap-1.5 flex-1 rounded-lg {primaryBtn} py-3 text-sm font-semibold text-white transition-colors shadow-xs"
			>
				<PrinterIcon class="h-4 w-4" />
				Imprimir (Enter)
			</button>
			<button
				onclick={onclose}
				class="flex-1 rounded-lg bg-gray-200 py-3 text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors shadow-xs"
			>
				Volver a Caja (Esc)
			</button>
		</div>
	</div>
</div>
