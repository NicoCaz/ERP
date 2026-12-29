<script lang="ts">
	import ConfirmDialog, { FormConfirmation } from "$lib/components/confirm-dialog.svelte";
	import { Button } from '$lib/components/ui/button/index.js';
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import PageHeader from '$lib/components/page-header.svelte';
	import OrderDocument from '$lib/components/order-document.svelte';
	import { shouldEmitInvoice } from '$lib/pos-invoicing';
	import { quoteWhatsAppUrl } from '$lib/invoice-doc';
	import { enhance } from '$app/forms';
	import { canCancel, nextStatuses } from '$lib/order-status';

	let { data, form } = $props();
	let facturando = $state(false);
	const order = $derived(data.order);
	const settings = $derived(data.settings);

	const STATUS: Record<string, { label: string }> = {
		QUOTE: { label: 'Presupuesto' },
		PENDING: { label: 'Borrador' },
		CONFIRMED: { label: 'Confirmado' },
		DELIVERED: { label: 'Entregado' },
		CANCELLED: { label: 'Cancelado' }
	};

	const statusOptions = $derived([
		...nextStatuses(order.status),
		...(canCancel(order.status, { hasIssuedInvoice: order.invoices.some((i) => i.status === 'ISSUED') }) ? (['CANCELLED'] as const) : [])
	]);


	const issued = $derived(order.invoices.find((i) => i.status === 'ISSUED') ?? null);
	const lastError = $derived(order.invoices.find((i) => i.status === 'ERROR') ?? null);
	const canInvoice = $derived(
		!issued && order.status !== 'CANCELLED' && order.status !== 'QUOTE' && shouldEmitInvoice(order.payments, true)
	);

	let doc: ReturnType<typeof OrderDocument>;

	const confirmation = new FormConfirmation();
</script>

<PageHeader
	title="Detalle de Pedido"
	description="Consultá los detalles e imprimí o descargá el comprobante en PDF."
	back="/ventas/pedidos"
	class="mb-6 print:hidden"
>
	<!-- Wraps: a quote shows five actions. -->
	<div class="flex flex-wrap items-center justify-end gap-3">
		<span class="text-sm text-muted-foreground">Estado: {STATUS[order.status]?.label ?? order.status}</span>
		{#if statusOptions.length > 0}
			<form
				method="POST"
				action="?/updateStatus" use:enhance={confirmation.submit((fields) => fields.get('status') === 'CANCELLED' ? '¿Cancelar el pedido? Se devuelve el stock y se anula la deuda en cuenta corriente.' : fields.get('status') === 'DELIVERED' ? '¿Ya se entregó el pedido? Después no se puede volver atrás.' : '')}
				class="flex items-center space-x-2"
			>
				<select
					name="status"
					aria-label="Nuevo estado del pedido"
					class="flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
				>
					{#each statusOptions as value (value)}
						<option {value}>{STATUS[value].label}</option>
					{/each}
				</select>
				<Button type="submit" disabled={confirmation.submitting} variant="outline">Aplicar</Button>
			</form>
		{/if}

		{#if order.status === 'QUOTE'}
			<form
				method="POST"
				class="order-last border-l pl-3" action="?/deleteQuote" use:enhance={confirmation.submit('¿Eliminar el presupuesto?')}
			>
				<Button type="submit" disabled={confirmation.submitting} variant="destructive">Eliminar presupuesto</Button>
			</form>
			<!-- Both re-open the order form prefilled; saving replaces this quote. -->
			<Button href="/ventas/pedidos/nuevo?quote={order.id}&edit=1" variant="outline">Editar presupuesto</Button>
			<Button href="/ventas/pedidos/nuevo?quote={order.id}" variant="outline">Confirmar pedido</Button>
			<!-- External: WhatsApp opens in its own tab. Text only; wa.me links cannot attach the PDF. -->
			<Button href={quoteWhatsAppUrl(order)} target="_blank" rel="noopener noreferrer" variant="outline">Enviar por WhatsApp</Button>
		{/if}

		{#if canInvoice}
			<form
				method="POST"
				action="?/facturar"
				use:enhance={({ cancel }) => {
					if (facturando) return cancel();
					facturando = true;
					return async ({ update }) => {
						try { await update(); } finally { facturando = false; }
					};
				}}
			>
				<Button type="submit" variant="outline" disabled={facturando}>{facturando ? 'Facturando...' : 'Facturar'}</Button>
			</form>
		{/if}

		<Button onclick={() => doc.print()}>
			<PrinterIcon class="mr-2 h-4 w-4" />
			Imprimir / PDF
		</Button>
	</div>
</PageHeader>

{#if form?.error}
	<p
		class="max-w-3xl mx-auto mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 print:hidden"
		role="alert"
	>
		{form.error}
	</p>
{:else if !issued && lastError}
	<p
		class="max-w-3xl mx-auto mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 print:hidden"
	>
		La factura falló: {lastError.arcaErrorMsg ?? 'error de ARCA'}. Podés reintentar con "Facturar".
	</p>
{/if}

{#if order.notes}
	<div
		class="max-w-3xl mx-auto mb-4 rounded-md border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-700 print:hidden"
	>
		<span class="font-semibold uppercase text-[11px] tracking-wider text-neutral-500 block mb-0.5">
			Notas internas (no se imprimen)
		</span>
		<p class="whitespace-pre-line">{order.notes}</p>
	</div>
{/if}

<OrderDocument bind:this={doc} {order} {settings} />


<ConfirmDialog
	open={!!confirmation.description}
	title="Confirmar acción"
	description={confirmation.description}
	onconfirm={() => confirmation.answer(true)}
	oncancel={() => confirmation.answer(false)}
/>
