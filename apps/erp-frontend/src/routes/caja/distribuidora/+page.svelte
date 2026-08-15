<script lang="ts">
	import type { PageData } from './$types';
	import {
		salesService,
		type B2BProduct,
		type B2BClient,
		type OrderResponse,
		type CreateOrderItem
	} from '$lib/services/b2b-sales.service';
	import { posService } from '$lib/services/pos.service';
	import CajaMovementModal from '$lib/components/caja/caja-movement-modal.svelte';
	import CajaCloseModal from '$lib/components/caja/caja-close-modal.svelte';

	let { data }: { data: PageData } = $props();

	const token = data.token ?? undefined;
	const opts = { token };
	const settings = data.settings;

	let session = $state(data.session);
	let openingCashInput = $state('');
	let openError = $state('');
	let showMovementModal = $state(false);
	let showCloseModal = $state(false);

	type CartItem = {
		product: B2BProduct;
		quantity: number;
		unitPrice: number;
		listPrice: number;
	};

	// --- Cliente ---
	let clients = $state<B2BClient[]>([]);
	let clientQuery = $state('');
	let selectedClient = $state<B2BClient | null>(null);
	let clientsLoaded = $state(false);

	let filteredClients = $derived(
		clientQuery.trim().length === 0
			? clients
			: clients.filter((c) =>
					c.name.toLowerCase().includes(clientQuery.toLowerCase()) ||
					(c.businessName ?? '').toLowerCase().includes(clientQuery.toLowerCase()) ||
					(c.cuit ?? '').includes(clientQuery)
				)
	);

	async function loadClients() {
		if (clientsLoaded) return;
		try {
			clients = await salesService.listClients(opts);
			clientsLoaded = true;
		} catch {
			clients = [];
		}
	}

	function selectClient(client: B2BClient) {
		selectedClient = client;
		clientQuery = '';
	}

	// --- Productos / carrito ---
	let searchQuery = $state('');
	let searchResults = $state<B2BProduct[]>([]);
	let isSearching = $state(false);
	let searchTimeout: ReturnType<typeof setTimeout> | null = null;
	let cart = $state<CartItem[]>([]);

	const cartTotal = $derived(cart.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0));

	async function doSearch(query: string) {
		if (query.length < 1) { searchResults = []; return; }
		isSearching = true;
		try {
			searchResults = await salesService.searchB2BProducts(query, opts);
		} catch {
			searchResults = [];
		} finally {
			isSearching = false;
		}
	}

	function onSearchInput() {
		if (searchTimeout) clearTimeout(searchTimeout);
		searchTimeout = setTimeout(() => doSearch(searchQuery.trim()), 200);
	}

	function addToCart(product: B2BProduct) {
		const listPrice = Number(product.price ?? 0);
		const existing = cart.find((i) => i.product.id === product.id);
		if (existing) {
			existing.quantity += 1;
			cart = [...cart];
		} else {
			cart = [...cart, { product, quantity: 1, unitPrice: listPrice, listPrice }];
		}
		searchQuery = '';
		searchResults = [];
	}

	function removeFromCart(index: number) {
		cart = cart.filter((_, i) => i !== index);
	}

	function updateQuantity(index: number, qty: number) {
		if (qty <= 0) { removeFromCart(index); return; }
		cart[index].quantity = qty;
		cart = [...cart];
	}

	function updatePrice(index: number, price: number) {
		if (isNaN(price) || price < 0) return;
		cart[index].unitPrice = price;
		cart = [...cart];
	}

	function clearAll() {
		cart = [];
		selectedClient = null;
	}

	// --- Cobrar ---
	let showPayModal = $state(false);
	let payMethod = $state<'CASH' | 'CARD' | 'TRANSFER' | 'ACCOUNT'>('CASH');
	let emitInvoice = $state(false);
	let saleError = $state('');
	let isSaving = $state(false);

	let lastOrder = $state<OrderResponse | null>(null);
	let showTicket = $state(false);

	function startPayment() {
		if (!selectedClient || cart.length === 0) return;
		saleError = '';
		payMethod = 'CASH';
		emitInvoice = false;
		showPayModal = true;
	}

	async function confirmSale() {
		if (isSaving || !selectedClient || cart.length === 0) return;
		isSaving = true;
		saleError = '';

		const items: CreateOrderItem[] = cart.map((i) => ({
			productId: i.product.id,
			quantity: i.quantity,
			unitPrice: i.unitPrice
		}));

		try {
			lastOrder = await salesService.createOrder(
				{
					clientId: selectedClient.id,
					items,
					payments: [{ method: payMethod, amount: cartTotal }],
					status: 'CONFIRMED',
					emitInvoice
				},
				opts
			);
			showPayModal = false;
			showTicket = true;
			cart = [];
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

	async function openSession() {
		const amount = parseFloat(openingCashInput);
		if (isNaN(amount) || amount < 0) {
			openError = 'Ingresá un monto válido.';
			return;
		}
		openError = '';
		try {
			session = await posService.openCashSession(
				{ openingCash: amount, channel: 'DISTRIBUIDORA' },
				opts
			);
		} catch (err) {
			openError = err instanceof Error ? err.message : 'Error al abrir la caja.';
		}
	}

	function onSessionClosed() {
		session = null;
		showCloseModal = false;
	}

	function formatMoney(value: string | number | null | undefined): string {
		return Number(value ?? 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	const PAYMENT_LABELS: Record<string, string> = {
		CASH: 'Efectivo',
		CARD: 'Tarjeta',
		TRANSFER: 'Transferencia',
		ACCOUNT: 'Cuenta Corriente'
	};
</script>

{#if !session}
	<div class="flex flex-1 items-center justify-center bg-amber-50/40">
		<div class="w-full max-w-md space-y-5 rounded-2xl border bg-white p-10 shadow-lg">
			<div class="text-center">
				<h2 class="text-xl font-bold text-gray-900">Abrir Caja Mayorista</h2>
				<p class="mt-1 text-sm text-gray-500">Contá el efectivo inicial para comenzar el turno.</p>
			</div>
			{#if openError}
				<div class="rounded-lg bg-red-50 p-3 text-sm text-red-700">{openError}</div>
			{/if}
			<div>
				<label for="opening-b2b" class="mb-1 block text-sm font-medium text-gray-700">Efectivo inicial</label>
				<div class="relative">
					<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
					<input id="opening-b2b" type="number" step="0.01" min="0" bind:value={openingCashInput}
						class="w-full rounded-lg border py-3 pl-8 pr-4 text-lg focus:border-amber-500 focus:ring-2 focus:ring-amber-200 focus:outline-none"
						placeholder="0.00" onkeydown={(e) => e.key === 'Enter' && openSession()} autofocus />
				</div>
			</div>
			<button onclick={openSession} class="w-full rounded-lg bg-amber-700 py-3 text-base font-semibold text-white hover:bg-amber-800">
				Abrir Caja
			</button>
		</div>
	</div>
{:else if showTicket && lastOrder}
	<div class="flex flex-1 items-center justify-center bg-gray-100">
		<div class="w-full max-w-sm">
			<div class="rounded-xl border bg-white p-6 shadow-lg">
				<div class="mb-4 text-center">
					<h3 class="text-lg font-bold">{settings.businessName}</h3>
					<p class="mt-1 text-xs text-gray-400">
						{new Date(lastOrder.createdAt).toLocaleString('es-AR')}
					</p>
				</div>
				<div class="border-t border-dashed pt-3">
					<p class="mb-2 text-xs font-bold text-gray-600">Pedido #{lastOrder.orderNumber}</p>
					<table class="w-full text-xs">
						<thead>
							<tr class="border-b text-left text-gray-500">
								<th class="pb-1 font-medium">Producto</th>
								<th class="pb-1 text-center font-medium">Cant.</th>
								<th class="pb-1 text-right font-medium">Precio</th>
								<th class="pb-1 text-right font-medium">Subt.</th>
							</tr>
						</thead>
						<tbody>
							{#each lastOrder.items as item (item.id)}
								<tr class="border-b border-dotted">
									<td class="py-1">{item.product?.name ?? ''}</td>
									<td class="py-1 text-center">{item.quantity}</td>
									<td class="py-1 text-right">${formatMoney(item.unitPrice)}</td>
									<td class="py-1 text-right">${formatMoney(item.subtotal)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="mt-3 border-t border-dashed pt-3">
					<div class="flex justify-between text-base font-bold">
						<span>TOTAL</span><span>${formatMoney(lastOrder.total)}</span>
					</div>
					{#each lastOrder.payments as pay (pay.id)}
						<div class="flex justify-between text-xs text-gray-600 mt-1">
							<span>{PAYMENT_LABELS[pay.method] ?? pay.method}</span><span>${formatMoney(pay.amount)}</span>
						</div>
					{/each}
				</div>
			</div>
			<button
				onclick={closeTicket}
				class="mt-4 w-full rounded-lg bg-amber-700 py-3 text-sm font-semibold text-white hover:bg-amber-800"
			>
				Nuevo Pedido
			</button>
		</div>
	</div>
{:else}
	<div class="flex flex-1">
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
						onfocus={loadClients}
						class="w-full rounded-lg border bg-gray-50 py-2.5 px-3 text-sm focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-200 focus:outline-none"
					/>
				{:else}
					<div class="flex items-center justify-between rounded-lg bg-amber-50 border border-amber-200 px-3 py-2">
						<div>
							<p class="text-sm font-semibold text-amber-900">{selectedClient.name}</p>
							{#if selectedClient.businessName}<p class="text-xs text-amber-700">{selectedClient.businessName}</p>{/if}
							<p class="text-xs text-amber-600">Saldo: ${formatMoney(selectedClient.balance)}</p>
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
									<span class="text-xs text-gray-400">${formatMoney(client.balance)}</span>
								</button>
							{/each}
						</div>
					{:else if clientsLoaded}
						<p class="mt-8 text-center text-sm text-gray-400">No se encontraron clientes</p>
					{/if}
				</div>
			{:else}
				<div class="border-b bg-white p-3">
					<input
						type="text"
						placeholder="Buscar producto por nombre, SKU o código..."
						bind:value={searchQuery}
						oninput={onSearchInput}
						class="w-full rounded-lg border bg-gray-50 py-2.5 px-3 text-sm focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-200 focus:outline-none"
					/>
				</div>
				<div class="flex-1 overflow-y-auto p-3">
					{#if isSearching}
						<p class="mt-8 text-center text-sm text-gray-400">Buscando...</p>
					{:else if searchResults.length > 0}
						<div class="space-y-1">
							{#each searchResults as product (product.id)}
								<button
									onclick={() => addToCart(product)}
									class="flex w-full items-center gap-3 rounded-lg bg-white p-3 text-left shadow-sm hover:bg-amber-50"
								>
									<div class="min-w-0 flex-1">
										<p class="truncate text-sm font-medium text-gray-900">{product.name}</p>
										<p class="text-xs text-gray-500">{product.sku}</p>
									</div>
									<div class="ml-3 text-right flex-shrink-0">
										<p class="text-sm font-bold text-gray-900">${formatMoney(product.price)}</p>
										<p class="text-[11px] text-gray-400">precio lista</p>
										<p class="text-[11px] {product.stock > 0 ? 'text-green-600' : 'text-red-500'}">
											{product.stock > 0 ? `${product.stock} en stock` : 'Sin stock'}
										</p>
									</div>
								</button>
							{/each}
						</div>
					{:else if searchQuery.length >= 2}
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
				{#if cart.length > 0}
					<button onclick={clearAll} class="text-xs text-red-500 hover:text-red-700">Limpiar</button>
				{/if}
			</div>

			<div class="flex-1 overflow-y-auto">
				{#if cart.length === 0}
					<div class="flex h-full items-center justify-center">
						<p class="text-sm text-gray-300">Seleccioná un cliente y agregá productos</p>
					</div>
				{:else}
					<div class="divide-y">
						{#each cart as item, i (item.product.id)}
							<div class="flex items-center gap-2 px-4 py-2.5 hover:bg-gray-50">
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-medium text-gray-900">{item.product.name}</p>
									<div class="mt-1 flex items-center gap-1">
										<span class="text-xs text-gray-400">$</span>
										<input
											type="number"
											step="0.01"
											value={item.unitPrice}
											class="w-20 rounded border py-0.5 px-1 text-xs focus:border-amber-400 focus:outline-none"
											onchange={(e) => updatePrice(i, parseFloat((e.target as HTMLInputElement).value))}
										/>
										<span class="text-xs text-gray-400">c/u</span>
										{#if item.listPrice > 0 && Math.abs(item.unitPrice - item.listPrice) > 0.009}
											<span class="text-[10px] text-amber-700">lista ${formatMoney(item.listPrice)}</span>
										{/if}
									</div>
								</div>
								<div class="flex items-center gap-1">
									<button
										onclick={() => updateQuantity(i, item.quantity - 1)}
										class="flex h-7 w-7 items-center justify-center rounded-md border text-sm font-bold text-gray-600 hover:bg-gray-100"
									>−</button>
									<input
										type="number"
										value={item.quantity}
										min="1"
										class="w-10 rounded border py-1 text-center text-sm focus:border-amber-400 focus:outline-none"
										onchange={(e) => { const v = parseInt((e.target as HTMLInputElement).value, 10); if (!isNaN(v)) updateQuantity(i, v); }}
									/>
									<button
										onclick={() => updateQuantity(i, item.quantity + 1)}
										class="flex h-7 w-7 items-center justify-center rounded-md border text-sm font-bold text-gray-600 hover:bg-gray-100"
									>+</button>
								</div>
								<span class="w-20 text-right text-sm font-bold text-gray-900">${formatMoney(item.unitPrice * item.quantity)}</span>
								<button onclick={() => removeFromCart(i)} class="ml-1 flex h-6 w-6 items-center justify-center rounded text-gray-300 hover:bg-red-50 hover:text-red-500">
									×
								</button>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			<div class="border-t">
				<div class="flex items-center justify-between bg-amber-900 px-5 py-4 text-white">
					<span class="text-lg font-bold">TOTAL</span>
					<span class="text-3xl font-black tabular-nums">${formatMoney(cartTotal)}</span>
				</div>
				<div class="flex gap-2 p-3">
					<button
						onclick={startPayment}
						disabled={!selectedClient || cart.length === 0}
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
						<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
						</svg>
					</button>
					<button
						onclick={() => { showCloseModal = true; }}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
						title="Cerrar caja"
						aria-label="Cerrar caja"
					>
						<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
						</svg>
					</button>
				</div>
			</div>
		</div>
	</div>

	{#if showPayModal}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" onclick={(e) => { if (e.target === e.currentTarget) showPayModal = false; }} onkeydown={(e) => { if (e.key === 'Escape') showPayModal = false; }}>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" onclick={(e) => e.stopPropagation()}>
				<h3 class="mb-4 text-lg font-bold">Confirmar Pedido</h3>
				<div class="mb-4 rounded-lg bg-gray-900 px-4 py-3 text-center">
					<p class="text-xs text-gray-400">Total</p>
					<p class="text-3xl font-black text-white tabular-nums">${formatMoney(cartTotal)}</p>
				</div>
				<label for="pay-method" class="mb-1 block text-xs font-medium text-gray-500">Método de pago</label>
				<select id="pay-method" bind:value={payMethod} class="mb-4 w-full rounded-lg border px-3 py-2.5 text-sm focus:border-amber-500 focus:outline-none">
					<option value="CASH">Efectivo</option>
					<option value="CARD">Tarjeta</option>
					<option value="TRANSFER">Transferencia</option>
					<option value="ACCOUNT">Cuenta Corriente</option>
				</select>

				<label class="flex cursor-pointer items-center gap-2 rounded-lg border p-3 hover:bg-gray-50">
					<input type="checkbox" bind:checked={emitInvoice} class="h-4 w-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500" />
					<span class="text-sm text-gray-700">Emitir Factura C</span>
				</label>

				{#if saleError}
					<div class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{saleError}</div>
				{/if}

				<button
					onclick={confirmSale}
					disabled={isSaving}
					class="mt-4 w-full rounded-lg bg-green-600 py-3.5 text-base font-bold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40"
				>
					{isSaving ? 'Registrando...' : 'Confirmar'}
				</button>
			</div>
		</div>
	{/if}
{/if}

{#if session}
	<CajaCloseModal
		open={showCloseModal}
		channel="DISTRIBUIDORA"
		{token}
		onclose={() => { showCloseModal = false; }}
		onclosed={onSessionClosed}
	/>
	<CajaMovementModal
		open={showMovementModal}
		channel="DISTRIBUIDORA"
		{token}
		accent="amber"
		onclose={() => { showMovementModal = false; }}
	/>
{/if}
