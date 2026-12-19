<script lang="ts">
	import type { Snippet } from 'svelte';
	import { formatDateTime, formatMoney } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';

	type Props = {
		settings: { businessName: string; address?: string | null; phone?: string | null };
		/** "Ticket" o "Pedido". */
		label: string;
		doc: {
			orderNumber: number;
			client?: { name: string } | null;
			createdAt: string | Date;
			total: string | number;
			items: {
				id: string;
				quantity: number;
				listPrice?: string | number | null;
				unitSurcharge?: string | number | null;
				surchargeReason?: string | null;
				unitPrice: string | number;
				subtotal: string | number;
				description?: string | null;
				product?: { name: string };
			}[];
			payments: { id: string; method: string; amount: string | number; surcharge?: string | number }[];
		};
		/** Pie propio de cada caja (vuelto, comprobante fiscal…). */
		children?: Snippet;
	};

	let { settings, label, doc, children }: Props = $props();
</script>

<div
	id="ticket-print"
	class="rounded-xl border bg-white p-6 shadow-lg tabular-nums print:shadow-none print:border-none print:px-0.5 print:py-0 print:rounded-none"
>
	<div class="mb-4 text-center">
		<h3 class="text-lg font-bold">{settings.businessName}</h3>
		{#if settings.address}<p class="text-xs text-gray-500">{settings.address}</p>{/if}
		{#if settings.phone}<p class="text-xs text-gray-500">Tel: {settings.phone}</p>{/if}
		<p class="mt-1 text-xs text-gray-400">{formatDateTime(doc.createdAt)}</p>
	</div>
	<div class="border-t border-dashed pt-3">
		<p class="mb-2 text-xs font-bold text-gray-600">{label} #{doc.orderNumber}</p>
		<table class="w-full text-xs print:text-[11px] tabular-nums">
			<thead>
				<tr class="border-b text-left text-gray-500">
					<th class="pb-1 pr-2 font-medium">Producto</th>
					<th class="pb-1 px-1 text-center font-medium whitespace-nowrap">Cant.</th>
					<th class="pb-1 pl-1 pr-2 text-right font-medium whitespace-nowrap">Precio</th>
					<th class="pb-1 pl-1 text-right font-medium whitespace-nowrap">Subt.</th>
				</tr>
			</thead>
			<tbody>
				{#each doc.items as item (item.id)}
					<tr class="border-b border-dotted align-top">
						<td class="py-1 pr-2 break-words">
							{item.description || item.product?.name}
							{#if Number(item.unitSurcharge) > 0}
								<span class="block text-[10px]">Incluye +{formatMoney(item.unitSurcharge)}/u</span>
								{#if item.surchargeReason}<span class="block text-[10px] text-gray-500 print:hidden">{item.surchargeReason}</span>{/if}
							{/if}
						</td>
						<td class="py-1 px-1 text-center whitespace-nowrap">{item.quantity}</td>
						<td class="py-1 pl-1 pr-2 text-right whitespace-nowrap">
							{#if item.listPrice && (Number(item.unitSurcharge) > 0 || Number(item.listPrice) > Number(item.unitPrice))}
								<span class="block text-[10px] text-gray-500 line-through print:text-black">{formatMoney(item.listPrice)}</span>
								<span class="block font-semibold">{formatMoney(item.unitPrice)}</span>
							{:else}
								<span>{formatMoney(item.unitPrice)}</span>
							{/if}
						</td>
						<td class="py-1 pl-1 text-right whitespace-nowrap">{formatMoney(item.subtotal)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<div class="mt-3 border-t border-dashed pt-3">
		<div class="flex justify-between gap-2 text-base print:text-sm font-bold">
			<span>TOTAL</span><span class="whitespace-nowrap">{formatMoney(doc.total)}</span>
		</div>
		{#each doc.payments as pay (pay.id)}
			{#if pay.method === 'ACCOUNT'}
				<div class="mt-1 flex justify-between gap-2 text-xs font-bold text-amber-800 print:text-black">
					<span>Pendiente en cuenta{doc.client?.name ? ` · ${doc.client.name}` : ''}</span>
					<span class="whitespace-nowrap">{formatMoney(pay.amount)}</span>
				</div>
			{:else}
				<div class="flex justify-between gap-2 text-xs text-gray-600 mt-1">
					<span>
						{PAYMENT_LABELS[pay.method] ?? pay.method}
						{#if Number(pay.surcharge) > 0}(+recargo {formatMoney(pay.surcharge)}){/if}
					</span>
					<span class="whitespace-nowrap">{formatMoney(pay.amount)}</span>
				</div>
			{/if}
		{/each}
	</div>
	{@render children?.()}
</div>
