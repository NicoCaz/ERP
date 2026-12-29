<script lang="ts">
	import ConfirmDialog from '$lib/components/confirm-dialog.svelte';
	import { onMount } from 'svelte';
	import { isBarcodeQuery } from '$lib/barcode-query';
	import { docNumber } from '$lib/day-report';
	import { requestKeyFor, type RequestKey } from '$lib/checkout-guards';
	import type { PageData } from './$types';
	import {
		salesService,
		type B2BProduct,
		type OrderResponse,
		type CreateOrderItem
	} from '$lib/services/b2b-sales.service';
	import * as Dialog from '$lib/components/ui/dialog';
	import CajaMovementModal from '$lib/components/caja/caja-movement-modal.svelte';
	import CajaMovementTicket from '$lib/components/caja/caja-movement-ticket.svelte';
	import type { MovementVoucher } from '$lib/cash-voucher';
	import CajaCloseModal from '$lib/components/caja/caja-close-modal.svelte';
	import CajaOpenScreen from '$lib/components/caja/caja-open-screen.svelte';
	import CajaTicket from '$lib/components/caja/caja-ticket.svelte';
	import QtyStepper from '$lib/components/caja/qty-stepper.svelte';
	import { Cart } from '$lib/caja-cart.svelte';
	import { formatMoney } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';
	import { invoiceMode } from '$lib/pos-invoicing';
	import { round2 } from '$lib/utils';
	import { invalidateAll } from '$app/navigation';
	import { deserialize } from '$app/forms';
	import CircleMinusIcon from '@lucide/svelte/icons/circle-minus';
	import LockIcon from '@lucide/svelte/icons/lock';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import ItemListTools from '$lib/components/item-list-tools.svelte';
	import { viewItems, type ItemSort } from '$lib/table-sort';

	let { data }: { data: PageData } = $props();

	type Client = PageData['clients'][number];

	// On a failed session read keep the last known session so the cart in progress stays visible;
	// the next reload recovers.
	let knownSession: PageData['session'] = null;
	const session = $derived.by(() => {
		if (!data.sessionError) knownSession = data.session;
		return knownSession;
	});
	type CartItem = {
		product: B2BProduct;
		quantity: number;
		unitPrice: number;
		listPrice: number;
		wholesale: boolean;
	};

	// Sin QR: la mayorista cobra con estos cuatro.
	const PAY_METHODS = ['CASH', 'CARD', 'QR', 'TRANSFER', 'ACCOUNT'] as const;

	let showMovementModal = $state(false);
	let showCloseModal = $state(false);
	let activeMovementVoucher = $state<MovementVoucher | null>(null);

	function openMovementVoucher(voucher: MovementVoucher) {
		showMovementModal = false;
		activeMovementVoucher = voucher;
		setTimeout(() => window.print(), 100);
	}

	// --- Cliente ---
	let clientQuery = $state('');
	let selectedClient = $state<Client | null>(null);

	let localClients = $derived(
		clientQuery.trim().length === 0
			? data.clients
			: data.clients.filter((c) =>
					c.name.toLowerCase().includes(clientQuery.toLowerCase()) ||
					(c.businessName ?? '').toLowerCase().includes(clientQuery.toLowerCase()) ||
					(c.cuit ?? '').includes(clientQuery)
				)
	);

	// The load ships only the first clients; when truncated, search the rest on the server.
	let remote = $state<{ q: string; clients: Client[] } | null>(null);
	let remoteFailed = $state(false);
	$effect(() => {
		const q = clientQuery.trim();
		if (!data.truncated || !q) return;
		remoteFailed = false;
		const timer = setTimeout(async () => {
			try {
				const body = new FormData();
				body.set('q', q);
				const res = await fetch('?/searchClients', { method: 'POST', body, headers: { accept: 'application/json', 'x-sveltekit-action': 'true' } });
				const result = deserialize(await res.text());
				if (result.type !== 'success') throw new Error(result.type);
				if (clientQuery.trim() === q) remote = { q, clients: (result.data?.clients ?? []) as Client[] };
			} catch {
				if (clientQuery.trim() === q) remoteFailed = true;
			}
		}, 300);
		return () => clearTimeout(timer);
	});
	let remoteReady = $derived(remote !== null && remote.q === clientQuery.trim());
	let filteredClients = $derived(
		data.truncated && clientQuery.trim() && remoteReady ? remote!.clients : localClients
	);
	// Only claim "no results" when the answer covers every client.
	let searchPending = $derived(data.truncated && (clientQuery.trim() ? !remoteReady && !remoteFailed : false));

	function selectClient(client: Client) {
		selectedClient = client;
		clientQuery = '';
	}

	// --- Productos / carrito ---
	let searchInput = $state<HTMLInputElement>();
	let barcodeError = $state('');
	let enterPending = false;
	let confirmClear = $state(false);
	let cashReceived = $state('');
	let itemQuery = $state('');
	let itemSort = $state<ItemSort>('added');
	let itemDir = $state<'asc' | 'desc'>('asc');
	const cart = new Cart<B2BProduct, CartItem>(salesService.searchB2BProducts, (results, query) => {
		if (isBarcodeQuery(query) && !results.length) {
			barcodeError = 'Código no encontrado';
			searchInput?.select();
		} else if (results.length && (enterPending || (isBarcodeQuery(query) && results.length === 1))) {
			addToCart(results[0], query);
		}
		enterPending = false;
	});

	// ponytail: lines keep their saved price (no re-pricing here); the client is picked again.
	onMount(() => cart.persist('erp:caja-distribuidora-cart'));

	let prevCanFocus = false;
	$effect(() => {
		const canFocus = Boolean(session && !showPayModal && !showCloseModal && !showMovementModal
			&& !confirmClear && !showTicket && !activeMovementVoucher);
		if (canFocus && !prevCanFocus) searchInput?.focus();
		prevCanFocus = canFocus;
	});

	function addToCart(product: B2BProduct, query?: string) {
		if (product.price === null) {
			barcodeError = 'Producto sin precio';
			searchInput?.select();
			return;
		}
		barcodeError = '';
		const listPrice = Number(product.price);
		cart.add(product, {
			product, quantity: 1, unitPrice: listPrice, listPrice,
			wholesale: product.wholesalePrice !== null
		}, query);
	}

	function toggleLineTier(item: CartItem) {
		const price = item.wholesale ? item.product.localPrice : item.product.wholesalePrice;
		if (price === null) return;
		item.wholesale = !item.wholesale;
		item.listPrice = Number(price);
		item.unitPrice = item.listPrice;
	}

	function updatePrice(item: CartItem, input: HTMLInputElement) {
		const price = input.valueAsNumber;
		if (Number.isFinite(price) && round2(price) > 0) item.unitPrice = round2(price);
		else input.value = String(item.unitPrice);
	}

	function clearAll() {
		confirmClear = false;
		barcodeError = '';
		cart.clear();
		saleKey = null;
		selectedClient = null;
	}

	// --- Cobrar ---
	let showPayModal = $state(false);
	let payMethod = $state<(typeof PAY_METHODS)[number]>('CASH');
	let emitInvoice = $state(false);
	// Solo informa: el servidor aplica la misma regla (pos-invoicing).
	const invoice = $derived(invoiceMode([{ method: payMethod, amount: 1 }]));
	let saleError = $state('');
	let isSaving = $state(false);

	let lastOrder = $state<OrderResponse | null>(null);
	let showTicket = $state(false);

	// Idempotency key bound to the exact payload: retrying the same order after a timeout keeps
	// the key (the server returns the booked order); any change to the order gets a new key.
	let saleKey: RequestKey | null = null;
	function startPayment() {
		if (!selectedClient || cart.items.length === 0) return;
		saleError = '';
		payMethod = 'CASH';
		cashReceived = '';
		emitInvoice = false;
		showPayModal = true;
	}

	const totalCents = $derived(Math.round(cart.total * 100));
	const tenderCents = $derived(cashReceived === '' ? totalCents : Math.round(Number(cashReceived.replace(',', '.')) * 100));
	const cashError = $derived.by(() => {
		if (payMethod !== 'CASH' || cashReceived === '') return '';
		if (!/^\d+(?:[.,]\d{1,2})?$/.test(cashReceived) || !Number.isSafeInteger(tenderCents)) {
			return 'Ingresá un monto válido.';
		}
		return tenderCents < totalCents ? 'El efectivo recibido es menor al total.' : '';
	});

	async function confirmSale() {
		if (isSaving || cashError || !selectedClient || cart.items.length === 0) return;
		isSaving = true;
		saleError = '';

		const items: CreateOrderItem[] = cart.items.map((i) => ({
			productId: i.product.id,
			quantity: i.quantity,
			unitPrice: i.unitPrice,
			wholesale: i.wholesale
		}));

		const order = {
			clientId: selectedClient.id,
			items,
			payments: [{ method: payMethod, amount: round2(cart.total) }],
			status: 'CONFIRMED' as const,
			emitInvoice
		};
		saleKey = requestKeyFor(saleKey, order);

		try {
			lastOrder = await salesService.createOrder({ ...order, clientRequestId: saleKey.id });
			showPayModal = false;
			showTicket = true;
			cart.clear();
			saleKey = null;
		} catch (err) {
			saleError = err instanceof Error ? err.message : 'Error al registrar el pedido.';
		} finally {
			isSaving = false;
		}
	}

	function closeTicket() {
		showTicket = false;
		lastOrder = null;
		selectedClient = null;
	}

	function onSessionClosed() {
		showCloseModal = false;
		invalidateAll();
	}
</script>

<svelte:window onkeydown={(e) => {
	if (showTicket && e.key.toLowerCase() === 'p') {
		e.preventDefault();
		window.print();
	}
}} onbeforeunload={(e) => { if (cart.items.length > 0) e.preventDefault(); }} />

{#if data.sessionError}
	<div role="status" class="pointer-events-none fixed top-12 left-1/2 z-50 -translate-x-1/2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 shadow-sm print:hidden">{data.sessionError}</div>
{/if}

{#if !session}
	<CajaOpenScreen title="Abrir Caja Mayorista" accent="amber" />
{:else if activeMovementVoucher}
	<CajaMovementTicket
		settings={data.settings}
		voucher={activeMovementVoucher}
		accent="amber"
		onclose={() => { activeMovementVoucher = null; }}
	/>
{:else if showTicket && lastOrder}
	<div class="flex flex-1 justify-center bg-gray-100 overflow-y-auto p-4 md:py-8 print:block print:bg-white print:p-0 print:overflow-visible">
		<div class="w-full max-w-sm my-auto pb-4 print:max-w-none print:my-0 print:pb-0">
			<div class="mb-3 flex gap-2 print:hidden">
				<button
					onclick={() => window.print()}
					class="flex-1 rounded-lg bg-gray-200 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors shadow-xs"
				>
					Imprimir
				</button>
				<button
					onclick={closeTicket}
					class="flex-1 rounded-lg bg-amber-700 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 transition-colors shadow-xs"
				>
					Nuevo Pedido
				</button>
			</div>
			<CajaTicket settings={data.settings} label="Pedido" doc={lastOrder}>
				{#if lastOrder.invoice?.status === 'ISSUED'}
					<div class="mt-4 border-t border-dashed pt-2 text-center text-[10px] text-gray-500">
						<p class="font-bold text-gray-700">Factura C {docNumber(lastOrder.invoice)}</p>
						<p>CAE {lastOrder.invoice.cae}</p>
						{#if lastOrder.invoice.isMock}
							<p class="mt-1 font-bold text-amber-600">COMPROBANTE SIMULADO — SIN VALIDEZ FISCAL</p>
						{/if}
					</div>
				{:else if lastOrder.invoice}
					<p class="mt-4 text-center text-[10px] font-bold text-red-600">
						Comprobante pendiente — no se pudo emitir
					</p>
				{/if}
			</CajaTicket>
			<div class="sticky bottom-2 z-10 mt-4 flex gap-2 print:hidden bg-gray-100/95 backdrop-blur p-1 rounded-lg">
				<button
					onclick={() => window.print()}
					class="flex-1 rounded-lg bg-gray-200 py-3 text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors shadow-xs"
				>
					Imprimir
				</button>
				<button
					onclick={closeTicket}
					class="flex-1 rounded-lg bg-amber-700 py-3 text-sm font-semibold text-white hover:bg-amber-800 transition-colors shadow-xs"
				>
					Nuevo Pedido
				</button>
			</div>
		</div>
	</div>
{:else}
	<div class="flex flex-1 print:hidden">
		<!-- Panel izquierdo: cliente + búsqueda -->
		<div class="flex w-[55%] flex-col border-r bg-gray-50">
			<div class="border-b bg-white p-3">
				{#if !selectedClient}
					<label for="client-search" class="mb-1 block text-xs font-medium text-gray-500">Cliente B2B *</label>
					<input
						id="client-search"
						type="text"
						placeholder="Buscar cliente por nombre o CUIT..."
						bind:value={clientQuery}
						class="w-full rounded-lg border bg-gray-50 py-2.5 px-3 text-sm focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-200 focus:outline-none"
					/>
				{:else}
					<div class="flex items-center justify-between rounded-lg bg-amber-50 border border-amber-200 px-3 py-2">
						<div>
							<p class="text-sm font-semibold text-amber-900">{selectedClient.name}</p>
							{#if selectedClient.businessName}<p class="text-xs text-amber-700">{selectedClient.businessName}</p>{/if}
							<p class="text-xs text-amber-600">Saldo: {formatMoney(selectedClient.balance)}</p>
						</div>
						<button onclick={() => (selectedClient = null)} class="text-xs text-amber-700 underline">Cambiar</button>
					</div>
				{/if}
			</div>

			{#if !selectedClient}
				<div class="flex-1 overflow-y-auto p-3">
					{#if filteredClients.length > 0}
						<div class="space-y-1">
							{#each filteredClients as client (client.id)}
								<button
									onclick={() => selectClient(client)}
									class="flex w-full items-center justify-between rounded-lg bg-white p-3 text-left shadow-sm hover:bg-amber-50"
								>
									<div>
										<p class="text-sm font-medium text-gray-900">{client.name}</p>
										{#if client.businessName}<p class="text-xs text-gray-500">{client.businessName}</p>{/if}
									</div>
									<span class="text-xs text-gray-400">{formatMoney(client.balance)}</span>
								</button>
							{/each}
						</div>
					{:else if searchPending}
						<p class="mt-8 text-center text-sm text-gray-400">Buscando clientes…</p>
					{:else if remoteFailed}
						<p class="mt-8 text-center text-sm text-gray-400">No se pudo buscar en todos los clientes. Reintentá.</p>
					{:else}
						<p class="mt-8 text-center text-sm text-gray-400">{data.truncated && !clientQuery.trim() ? 'Escribí para buscar un cliente' : 'No se encontraron clientes'}</p>
					{/if}
				</div>
			{:else}
				<div class="border-b bg-white p-3">
					<input
						type="text"
						placeholder="Buscar producto por nombre, SKU o código..."
						bind:this={searchInput}
						value={cart.query}
						oninput={(e) => {
							cart.query = e.currentTarget.value;
							cart.results = [];
							barcodeError = '';
							enterPending = false;
							cart.debounceSearch(isBarcodeQuery(cart.query.trim()) ? 50 : 200);
						}}
						onkeydown={(e) => {
							if (e.key !== 'Enter' || !cart.query.trim()) return;
							e.preventDefault();
							if (cart.results.length) addToCart(cart.results[0]);
							else enterPending = true;
						}}
						class="w-full rounded-lg border bg-gray-50 py-2.5 px-3 text-sm focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-200 focus:outline-none"
					/>
				</div>
				<div class="flex-1 overflow-y-auto p-3">
					{#if barcodeError}
						<p role="alert" class="text-sm text-red-600">{barcodeError}</p>
					{:else if cart.isSearching}
						<p class="mt-8 text-center text-sm text-gray-400">Buscando...</p>
					{:else if cart.results.length > 0}
						<div class="space-y-1">
							{#each cart.results as product (product.id)}
								<button
									onclick={() => addToCart(product)}
									disabled={product.price === null}
									class="flex w-full items-center gap-3 rounded-lg bg-white p-3 text-left shadow-sm hover:bg-amber-50"
								>
									<div class="min-w-0 flex-1">
										<p class="truncate text-sm font-medium text-gray-900">{product.name}</p>
										<p class="text-xs text-gray-500">{product.sku}</p>
									</div>
									<div class="ml-3 text-right flex-shrink-0">
										{#if product.price === null}
											<p class="text-sm text-gray-500">Sin precio</p>
										{:else}
											<p class="text-sm font-bold text-gray-900">{formatMoney(product.price)}</p>
											<p class="text-[11px] text-gray-400">{product.wholesalePrice ? 'Mayorista' : 'Local'}</p>
										{/if}
										<p class="text-[11px] {product.stock > 0 ? 'text-green-600' : 'text-red-500'}">
											{product.stock > 0 ? `${product.stock} en stock` : 'Sin stock'}
										</p>
									</div>
								</button>
							{/each}
						</div>
					{:else if cart.query.length >= 2}
						<p class="mt-8 text-center text-sm text-gray-400">No se encontraron productos</p>
					{:else}
						<div class="flex h-full flex-col items-center justify-center text-gray-300">
							<p class="text-sm">Buscá un producto para agregar al pedido</p>
						</div>
					{/if}
				</div>
			{/if}
		</div>

		<!-- Panel derecho: carrito -->
		<div class="flex w-[45%] flex-col bg-white">
			<div class="flex items-center justify-between border-b px-4 py-3">
				<h3 class="text-sm font-bold text-gray-900">Pedido</h3>
				{#if cart.items.length > 0}
					<button onclick={() => cart.items.length > 1 ? confirmClear = true : clearAll()} class="text-xs text-red-500 hover:text-red-700">Limpiar</button>
				{/if}
			</div>

			<div class="flex-1 overflow-y-auto">
				{#if cart.items.length === 0}
					<div class="flex h-full items-center justify-center">
						<p class="text-sm text-gray-300">Seleccioná un cliente y agregá productos</p>
					</div>
				{:else}
					{#if cart.items.length > 1}
						<div class="border-b px-4 py-2"><ItemListTools bind:query={itemQuery} bind:sort={itemSort} bind:dir={itemDir} /></div>
					{/if}
					<div class="divide-y">
						{#each viewItems(cart.items, (it) => it.product.name, itemQuery, itemSort, itemDir) as { item, index: i } (item.product.id)}
							<div class="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-50">
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-medium text-gray-900">{item.product.name}</p>
									<button
										type="button"
										class="mt-1 rounded border px-1.5 py-0.5 text-xs disabled:border-transparent"
										aria-label={`Precio mayorista para ${item.product.name}`}
										aria-pressed={item.wholesale}
										disabled={(item.wholesale ? item.product.localPrice : item.product.wholesalePrice) === null}
										onclick={() => toggleLineTier(item)}
									>{item.wholesale ? 'Mayorista' : 'Local'}</button>
									<div class="mt-1 flex items-center gap-1">
										<span class="text-xs text-gray-400">$</span>
										<input
											type="number"
											step="0.01"
											value={item.unitPrice}
											class="w-20 rounded border py-0.5 px-1 text-xs focus:border-amber-400 focus:outline-none"
											onchange={(e) => updatePrice(item, e.currentTarget)}
										/>
										<span class="text-xs text-gray-400">c/u</span>
										{#if item.listPrice > 0 && Math.abs(item.unitPrice - item.listPrice) > 0.009}
											<span class="text-[10px] text-amber-700">lista {formatMoney(item.listPrice)}</span>
										{/if}
									</div>
								</div>
								<QtyStepper quantity={item.quantity} onchange={(qty) => cart.setQuantity(i, qty)} accent="amber" />
								<span class="w-20 text-right text-sm font-bold text-gray-900">{formatMoney(item.unitPrice * item.quantity)}</span>
								<button onclick={() => cart.remove(i)} class="ml-1 flex h-6 w-6 items-center justify-center rounded text-gray-300 hover:bg-red-50 hover:text-red-500">
									×
								</button>
							</div>
						{:else}
							<p class="px-4 py-6 text-center text-sm text-gray-400">Ningún producto del pedido coincide con la búsqueda.</p>
						{/each}
					</div>
				{/if}
			</div>

			<div class="border-t">
				<div class="flex items-center justify-between bg-amber-900 px-5 py-4 text-white">
					<span class="text-lg font-bold">TOTAL</span>
					<span class="text-3xl font-black tabular-nums">{formatMoney(cart.total)}</span>
				</div>
				<div class="flex gap-2 p-3">
					<button
						onclick={startPayment}
						disabled={!selectedClient || cart.items.length === 0}
						class="flex-1 rounded-lg bg-green-600 py-3.5 text-base font-bold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40"
					>
						Confirmar Pedido
					</button>
					<button
						onclick={() => { showMovementModal = true; }}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
						title="Retiro / pago"
						aria-label="Retiro o pago desde caja"
					>
						<CircleMinusIcon class="h-5 w-5" />
					</button>
					<a
						href="/caja/distribuidora/resumen"
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
						title="Resumen del día"
						aria-label="Resumen del día"
					>
						<FileTextIcon class="h-5 w-5" />
					</a>
					<button
						onclick={() => { showCloseModal = true; }}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
						title="Cerrar caja"
						aria-label="Cerrar caja"
					>
						<LockIcon class="h-5 w-5" />
					</button>
				</div>
			</div>
		</div>
	</div>

	<ConfirmDialog open={confirmClear} title="¿Limpiar pedido?"
		description="Se quitarán todos los productos y el cliente." confirmLabel="Limpiar"
		onconfirm={clearAll} oncancel={() => confirmClear = false} />

	<Dialog.Root bind:open={showPayModal}>
		<Dialog.Content class="block p-6 sm:max-w-md">
			<Dialog.Title class="mb-4 text-lg font-bold">Confirmar Pedido</Dialog.Title>
			<form onsubmit={(e) => { e.preventDefault(); confirmSale(); }}>
				<div class="mb-4 rounded-lg bg-gray-900 px-4 py-3 text-center">
					<p class="text-xs text-gray-400">Total</p>
					<p class="text-3xl font-black text-white tabular-nums">{formatMoney(cart.total)}</p>
				</div>
				<label for="pay-method" class="mb-1 block text-xs font-medium text-gray-500">Método de pago</label>
				<select id="pay-method" bind:value={payMethod} class="mb-4 w-full rounded-lg border px-3 py-2.5 text-sm focus:border-amber-500 focus:outline-none">
					{#each PAY_METHODS as method (method)}
						<option value={method}>{PAYMENT_LABELS[method]}</option>
					{/each}
				</select>

				{#if payMethod === 'CASH'}
					<label for="cash" class="text-sm">Paga con</label>
					<div class="flex gap-2">
						<input id="cash" type="text" inputmode="decimal" aria-invalid={!!cashError} placeholder="Exacto" bind:value={cashReceived} class="w-full rounded border p-2 tabular-nums" />
						<button type="button" onclick={() => cashReceived = String(totalCents / 100)}>Exacto</button>
					</div>
					{#if cashError}
						<p role="alert" class="mb-4 text-sm text-red-600">{cashError}</p>
					{:else}
						<p class="mb-4 tabular-nums">Vuelto {formatMoney((tenderCents - totalCents) / 100)}</p>
					{/if}
				{/if}

				{#if invoice === 'optional'}
					<label class="flex cursor-pointer items-center gap-2 rounded-lg border p-3 hover:bg-gray-50">
						<input type="checkbox" bind:checked={emitInvoice} class="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500" />
						<span class="text-sm text-gray-700">Emitir Factura C</span>
					</label>
				{:else}
					<p class="rounded-lg border p-3 text-sm text-gray-600">
						{invoice === 'always' ? 'Tarjeta y QR se facturan siempre (Factura C).' : 'Transferencia y cuenta corriente no se facturan.'}
					</p>
				{/if}

				{#if saleError}
					<div class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{saleError}</div>
				{/if}

				<button
					type="submit"
					disabled={isSaving || !!cashError}
					class="mt-4 w-full rounded-lg bg-green-600 py-3.5 text-base font-bold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40"
				>
					{isSaving ? 'Registrando...' : 'Confirmar'}
				</button>
			</form>
		</Dialog.Content>
	</Dialog.Root>
{/if}

{#if showCloseModal}
	<CajaCloseModal channel="DISTRIBUIDORA" initialSessionId={session?.id} onclose={() => { showCloseModal = false; }} onclosed={onSessionClosed} />
{/if}
{#if showMovementModal}
	<CajaMovementModal
		channel="DISTRIBUIDORA"
		accent="amber"
		cashierName={data.user?.username ?? null}
		onvoucher={openMovementVoucher}
		onclose={() => { showMovementModal = false; }}
	/>
{/if}

<style>
	@media print {
		:global(body) { background: white !important; }
		:global(header), .print\:hidden { display: none !important; }
	}
</style>
