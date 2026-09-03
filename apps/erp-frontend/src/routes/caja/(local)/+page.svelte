<script lang="ts">
	import type { PageData } from './$types';
	import {
		posService,
		type PosProduct,
		type SaleResponse,
		type PosSaleItem,
		type CashSession
	} from '$lib/services/pos.service';
	import CajaMovementModal from '$lib/components/caja/caja-movement-modal.svelte';
	import CajaCloseModal from '$lib/components/caja/caja-close-modal.svelte';
	import { isBarcodeQuery } from '$lib/barcode-query';
	import { todayInArgentina } from '$lib/pos-invoicing';
	import { docNumber } from '$lib/day-report';

	let { data }: { data: PageData } = $props();

	type CartItem = {
		product: PosProduct | null;
		quantity: number;
		description: string;
		unitPrice: number;
	};

	const token = $derived(data.token ?? undefined);
	const opts = $derived({ token });
	const settings = $derived(data.settings);

	// --- Estado ---
	// svelte-ignore state_referenced_locally
	let session = $state<any>(data.session);
	let openingCashInput = $state('');
	let openError = $state('');

	let searchQuery = $state('');
	let searchResults = $state<PosProduct[]>([]);
	let cart = $state<CartItem[]>([]);
	let isSearching = $state(false);
	let searchTimeout: ReturnType<typeof setTimeout> | null = null;
	let searchInputEl = $state<HTMLInputElement | null>(null);
	let consultarPrecio = $state(false);

	// Monto suelto modal
	let showMontoModal = $state(false);
	let montoDescription = $state('');
	let montoAmount = $state('');

	// Cobro modal
	let showPayModal = $state(false);
	let payMode = $state<'CASH' | 'CARD' | 'QR' | 'SPLIT'>('CASH');
	let cashReceived = $state('');
	let splitCash = $state('');
	let splitCard = $state('');
	let emitFactura = $state(false);
	let saleError = $state('');
	let isSaving = $state(false);

	// Ticket post-venta
	let lastSale = $state<SaleResponse | null>(null);
	let showTicket = $state(false);
	let lastPayMode = $state<'CASH' | 'CARD' | 'QR' | 'SPLIT'>('CASH');
	let lastCashReceived = $state(0);

	// Cerrar caja / retiros
	let showCloseModal = $state(false);
	let showMovementModal = $state(false);

	let showShortcuts = $state(false);
	let saleCount = $state(0);

	// Resúmenes del día
	let showReportsModal = $state(false);
	let reportDate = $state(todayInArgentina());

	function openReports() {
		reportDate = todayInArgentina();
		showReportsModal = true;
	}

	const dayReportUrl = (scope: 'todas' | 'detallado') =>
		`/caja/api/pos/day-report?date=${encodeURIComponent(reportDate)}&scope=${scope}`;

	// --- Derivados ---
	const cartTotal = $derived(cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0));
	const cartItemCount = $derived(cart.reduce((sum, item) => sum + item.quantity, 0));

	const cashChange = $derived(() => {
		if (payMode === 'CASH') {
			const received = parseFloat(cashReceived);
			return isNaN(received) ? 0 : received - cartTotal;
		}
		return 0;
	});

	const splitRemaining = $derived(() => {
		const c = parseFloat(splitCash) || 0;
		const d = parseFloat(splitCard) || 0;
		return cartTotal - c - d;
	});

	const cardSurchargePercent = $derived(Number(settings.cardSurchargePercent) || 0);

	const cardPortion = $derived(() => {
		if (payMode === 'CASH') return 0;
		if (payMode === 'CARD') return cartTotal;
		if (payMode === 'SPLIT') return parseFloat(splitCard) || 0;
		return 0;
	});

	const cardSurcharge = $derived(() => cardPortion() * (cardSurchargePercent / 100));

	const totalToCharge = $derived(() => cartTotal + cardSurcharge());

	// Cobro 100% en efectivo. Solo en ese caso el operador decide el tipo de ticket;
	// con cualquier tramo electrónico el servidor lo resuelve por su cuenta.
	const isPureCash = $derived.by(() => {
		if (payMode === 'CASH') return true;
		if (payMode === 'SPLIT') return (parseFloat(splitCard) || 0) <= 0;
		return false;
	});

	const canConfirmSale = $derived(() => {
		if (cart.length === 0) return false;
		if (payMode === 'QR') return true;
		if (payMode === 'CASH') {
			const received = parseFloat(cashReceived);
			return !isNaN(received) && received >= cartTotal;
		}
		if (payMode === 'CARD') return true;
		if (payMode === 'SPLIT') {
			const c = parseFloat(splitCash) || 0;
			const d = parseFloat(splitCard) || 0;
			return Math.abs(c + d - cartTotal) < 0.01 && c >= 0 && d >= 0;
		}
		return false;
	});

	// --- Sesión de caja ---
	async function openSession() {
		const amount = parseFloat(openingCashInput);
		if (isNaN(amount) || amount < 0) { openError = 'Ingresá un monto válido.'; return; }
		openError = '';
		try {
			session = await posService.openCashSession({ openingCash: amount, channel: 'LOCAL' }, opts);
			saleCount = 0;
		} catch (err) {
			openError = err instanceof Error ? err.message : 'Error al abrir la caja.';
		}
	}

	async function openCloseModal() {
		showCloseModal = true;
	}

	function onSessionClosed() {
		session = null;
		showCloseModal = false;
		saleCount = 0;
	}

	function openMovementModal() {
		showMovementModal = true;
	}

	// --- Búsqueda ---
	async function doSearch(query: string) {
		if (query.length < 1) { searchResults = []; return; }
		isSearching = true;
		try {
			searchResults = await posService.searchProducts(query, opts);
			const isBarcode = isBarcodeQuery(query);
			if (isBarcode && searchResults.length === 1 && !consultarPrecio) {
				addToCart(searchResults[0]);
				return;
			}
		} catch { searchResults = []; }
		finally { isSearching = false; }
	}

	function onSearchInput() {
		if (searchTimeout) clearTimeout(searchTimeout);
		const query = searchQuery.trim();
		const isBarcode = isBarcodeQuery(query);
		searchTimeout = setTimeout(() => doSearch(query), isBarcode ? 50 : 200);
	}

	function addToCart(product: PosProduct) {
		if (consultarPrecio) return;
		const price = Number(product.price ?? 0);
		const existing = cart.find((item) => item.product?.id === product.id);
		if (existing) {
			existing.quantity += 1;
			cart = [...cart];
		} else {
			cart = [...cart, { product, quantity: 1, description: product.name, unitPrice: price }];
		}
		searchQuery = '';
		searchResults = [];
		focusSearch();
	}

	function addMontoSuelto() {
		const amount = parseFloat(montoAmount);
		if (isNaN(amount) || amount <= 0 || !montoDescription.trim()) return;
		cart = [...cart, {
			product: null,
			quantity: 1,
			description: montoDescription.trim(),
			unitPrice: amount,
		}];
		showMontoModal = false;
		montoDescription = '';
		montoAmount = '';
		focusSearch();
	}

	function removeFromCart(index: number) { cart = cart.filter((_, i) => i !== index); }

	function updateQuantity(index: number, qty: number) {
		if (qty <= 0) { removeFromCart(index); return; }
		cart[index].quantity = qty;
		cart = [...cart];
	}

	function clearCart() { cart = []; focusSearch(); }

	// --- Ofertas (aplicación manual del cajero) ---
	const offers = $derived(data.offers ?? []);

	function resolveProductPrice(product: any): number {
		if (!product) return 0;
		if (Array.isArray(product.prices) && product.prices.length > 0) {
			const def = product.prices.find((p: any) => p.priceTier?.isDefault);
			return Number(def?.price ?? product.prices[0]?.price ?? 0);
		}
		return Number(product.price || 0);
	}

	function getOfferTargetPrice(offer: (typeof offers)[number]): number {
		if (offer.discountType === 'PAY_X_GET_Y' && offer.payQuantity) {
			const item = offer.items?.[0];
			if (item) {
				const line = cart.find((c) => c.product?.id === item.productId);
				const unitPrice = line ? line.unitPrice : resolveProductPrice(item.product);
				return Math.round(Number(offer.payQuantity) * unitPrice * 100) / 100;
			}
		}
		if (offer.discountType === 'PERCENTAGE' && offer.discountPercent) {
			const normalTotal = (offer.items ?? []).reduce((sum: number, oi: any) => {
				const line = cart.find((c) => c.product?.id === oi.productId);
				const unitPrice = line ? line.unitPrice : resolveProductPrice(oi.product);
				return sum + unitPrice * oi.quantity;
			}, 0);
			return Math.round(normalTotal * (1 - Number(offer.discountPercent) / 100) * 100) / 100;
		}
		return Number(offer.totalPrice);
	}

	// ponytail: exige cantidad EXACTA por producto (no reparte oferta+precio normal en una misma línea).
	function offerAppliesToCart(offer: (typeof offers)[number]) {
		return offer.items.every((oi: any) => {
			const line = cart.find((c) => c.product?.id === oi.productId);
			return line !== undefined && line.quantity === oi.quantity;
		});
	}

	const applicableOffers = $derived(offers.filter((o: any) => offerAppliesToCart(o)));

	function applyOffer(offer: (typeof offers)[number]) {
		const matchedLines = offer.items.map((oi: any) => ({
			oi,
			line: cart.find((c) => c.product?.id === oi.productId)!
		}));
		const normalTotal = matchedLines.reduce(
			(sum, m) => sum + m.line.unitPrice * m.line.quantity,
			0
		);
		const target = getOfferTargetPrice(offer);
		let assigned = 0;
		matchedLines.forEach((m, idx) => {
			const isLast = idx === matchedLines.length - 1;
			const originalSubtotal = m.line.unitPrice * m.line.quantity;
			const share = isLast
				? target - assigned
				: normalTotal > 0
					? Math.round((originalSubtotal / normalTotal) * target * 100) / 100
					: 0;
			assigned += share;
			m.line.unitPrice = Math.round((share / m.line.quantity) * 100) / 100;
			m.line.description = `${m.line.description} (oferta: ${offer.name})`;
		});
		cart = [...cart];
	}

	function focusSearch() { setTimeout(() => searchInputEl?.focus(), 50); }

	// --- Cobrar ---
	function startPayment() {
		if (cart.length === 0) return;
		saleError = ''; payMode = 'CASH'; cashReceived = String(cartTotal);
		splitCash = ''; splitCard = '';
		emitFactura = false; showPayModal = true;
		setTimeout(() => {
			const el = document.getElementById('pay-cash-input');
			if (el) { (el as HTMLInputElement).select(); el.focus(); }
		}, 100);
	}

	async function confirmSale() {
		if (isSaving || !canConfirmSale()) return;
		isSaving = true; saleError = '';

		const items: PosSaleItem[] = cart.map((item) => {
			if (item.product) {
				return { productId: item.product.id, quantity: item.quantity };
			}
			return { quantity: item.quantity, description: item.description, unitPrice: item.unitPrice };
		});

		type PayEntry = { method: 'CASH' | 'CARD' | 'QR'; amount: number };
		const payments: PayEntry[] = [];
		if (payMode === 'CASH') payments.push({ method: 'CASH', amount: cartTotal });
		else if (payMode === 'CARD') payments.push({ method: 'CARD', amount: cartTotal });
		else if (payMode === 'QR') payments.push({ method: 'QR', amount: cartTotal });
		else {
			const c = parseFloat(splitCash) || 0;
			const d = parseFloat(splitCard) || 0;
			if (c > 0) payments.push({ method: 'CASH', amount: c });
			if (d > 0) payments.push({ method: 'CARD', amount: d });
		}

		try {
			lastSale = await posService.createSale(
				{
					items,
					payments,
					// Solo aplica al efectivo puro: el servidor ignora este flag cuando
					// entra un cobro electrónico.
					emitInvoice: isPureCash ? emitFactura : undefined,
				},
				opts
			);
			lastPayMode = payMode;
			lastCashReceived = payMode === 'CASH' ? (parseFloat(cashReceived) || 0) : 0;
			showPayModal = false; showTicket = true; cart = []; saleCount += 1;
		} catch (err) {
			saleError = err instanceof Error ? err.message : 'Error al registrar la venta.';
		} finally { isSaving = false; }
	}

	// El servidor solo acepta estos tres en la caja local (assertPosPayments).
	const PAY_LABELS: Record<string, string> = {
		CASH: 'Efectivo',
		CARD: 'Tarjeta',
		QR: 'QR'
	};

	function printTicket() { window.print(); }

	function closeTicketAndReset() { showTicket = false; lastSale = null; focusSearch(); }

	// --- Keyboard shortcuts ---
	function handleGlobalKeydown(e: KeyboardEvent) {
		if (showMovementModal) {
			if (e.key === 'Escape') showMovementModal = false;
			return;
		}
		if (showMontoModal) {
			if (e.key === 'Escape') showMontoModal = false;
			if (e.key === 'Enter' && (e.target as HTMLElement).id === 'monto-amount') { e.preventDefault(); addMontoSuelto(); }
			return;
		}
		if (showCloseModal || showShortcuts || showReportsModal) {
			if (e.key === 'Escape') { showCloseModal = false; showShortcuts = false; showReportsModal = false; }
			return;
		}
		if (showTicket) {
			if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') { e.preventDefault(); closeTicketAndReset(); }
			return;
		}
		if (showPayModal) {
			if (e.key === 'Escape') { e.preventDefault(); showPayModal = false; focusSearch(); }
			if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); confirmSale(); }
			return;
		}
		if (e.key === 'F1') { e.preventDefault(); showShortcuts = !showShortcuts; }
		if (e.key === 'F2') { e.preventDefault(); startPayment(); }
		if (e.key === 'F3') { e.preventDefault(); consultarPrecio = !consultarPrecio; }
		if (e.key === 'F4') { e.preventDefault(); showMontoModal = true; }
		if (e.key === 'F6') { e.preventDefault(); openMovementModal(); }
		if (e.key === 'F7') { e.preventDefault(); openReports(); }
		if (e.key === 'Escape') { e.preventDefault(); if (searchQuery) { searchQuery = ''; searchResults = []; } }
		if (e.key === 'F8') { e.preventDefault(); clearCart(); }
	}

	function handleSearchKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			if (consultarPrecio) return;
			if (searchQuery.trim() === '' && cart.length > 0) startPayment();
			else if (searchResults.length >= 1) addToCart(searchResults[0]);
		}
	}

	function formatMoney(value: string | number | null | undefined): string {
		return Number(value ?? 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}

	function formatTime(iso: string): string {
		return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
	}
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

{#if !session}
	<!-- ===================== APERTURA DE CAJA ===================== -->
	<div class="flex flex-1 items-center justify-center bg-gray-50">
		<div class="w-full max-w-md space-y-5 rounded-2xl border bg-white p-10 shadow-lg">
			<div class="text-center">
				<div class="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-blue-100">
					<svg class="h-8 w-8 text-blue-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
					</svg>
				</div>
				<h2 class="text-xl font-bold text-gray-900">Abrir Caja</h2>
				<p class="mt-1 text-sm text-gray-500">Contá el efectivo inicial para comenzar tu turno.</p>
			</div>
			{#if openError}
				<div class="rounded-lg bg-red-50 p-3 text-sm text-red-700">{openError}</div>
			{/if}
			<div>
				<label for="opening" class="mb-1 block text-sm font-medium text-gray-700">Efectivo inicial</label>
				<div class="relative">
					<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
					<input id="opening" type="number" step="0.01" min="0" bind:value={openingCashInput}
						class="w-full rounded-lg border py-3 pl-8 pr-4 text-lg focus:border-blue-500 focus:ring-2 focus:ring-blue-200 focus:outline-none"
						placeholder="0.00" onkeydown={(e) => e.key === 'Enter' && openSession()} autofocus />
				</div>
			</div>
			<button onclick={openSession} class="w-full rounded-lg bg-blue-700 py-3 text-base font-semibold text-white hover:bg-blue-800 active:bg-blue-900 transition-colors">
				Abrir Caja
			</button>
		</div>
	</div>

{:else if showTicket && lastSale}
	<!-- ===================== TICKET POST-VENTA ===================== -->
	<div class="flex flex-1 items-center justify-center bg-gray-100">
		<div class="w-full max-w-sm">
			<div id="ticket-print" class="rounded-xl border bg-white p-6 shadow-lg print:shadow-none print:border-none print:p-2 print:rounded-none">
				<div class="text-center mb-4">
					<h3 class="text-lg font-bold">{settings.businessName}</h3>
					{#if settings.address}<p class="text-xs text-gray-500">{settings.address}</p>{/if}
					{#if settings.phone}<p class="text-xs text-gray-500">Tel: {settings.phone}</p>{/if}
					<p class="mt-1 text-xs text-gray-400">{new Date(lastSale.createdAt).toLocaleDateString('es-AR')} {formatTime(lastSale.createdAt)}</p>
				</div>
				<div class="border-t border-dashed pt-3">
					<p class="mb-2 text-xs font-bold text-gray-600">Ticket #{lastSale.orderNumber}</p>
					<table class="w-full text-xs">
						<thead><tr class="border-b text-left text-gray-500">
							<th class="pb-1 font-medium">Producto</th><th class="pb-1 text-center font-medium">Cant.</th>
							<th class="pb-1 text-right font-medium">Precio</th><th class="pb-1 text-right font-medium">Subt.</th>
						</tr></thead>
						<tbody>
							{#each lastSale.items as item (item.id)}
								<tr class="border-b border-dotted">
									<td class="py-1">{item.description || item.product.name}</td>
									<td class="py-1 text-center">{item.quantity}</td>
									<td class="py-1 text-right">${formatMoney(item.unitPrice)}</td>
									<td class="py-1 text-right">${formatMoney(item.subtotal)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<div class="mt-3 border-t border-dashed pt-3">
					<div class="flex justify-between text-base font-bold"><span>TOTAL</span><span>${formatMoney(lastSale.total)}</span></div>
					{#each lastSale.payments as pay (pay.id)}
						<div class="flex justify-between text-xs text-gray-600 mt-1">
							<span>{PAY_LABELS[pay.method] ?? pay.method}{Number(pay.surcharge) > 0 ? ` (+recargo $${formatMoney(pay.surcharge)})` : ''}</span><span>${formatMoney(pay.amount)}</span>
						</div>
					{/each}
					{#if lastSale.payments.some((p) => Number(p.surcharge) > 0)}
						<div class="flex justify-between text-sm font-bold mt-1">
							<span>TOTAL COBRADO</span><span>${formatMoney(lastSale.payments.reduce((s, p) => s + Number(p.amount), 0))}</span>
						</div>
					{/if}
					{#if lastPayMode === 'CASH' && lastCashReceived > Number(lastSale.total)}
						<div class="flex justify-between text-xs font-bold text-green-700 mt-1">
							<span>Vuelto</span><span>${formatMoney(lastCashReceived - Number(lastSale.total))}</span>
						</div>
					{/if}
				</div>
				<!-- El pie sale del comprobante que realmente devolvió el backend, no de lo
				     que se pidió antes de cobrar: si la emisión falla, el ticket lo dice. -->
				{#if lastSale.invoice?.status === 'ISSUED'}
					<div class="mt-4 border-t border-dashed pt-2 text-center text-[10px] text-gray-500">
						<p class="font-bold text-gray-700">Factura C {docNumber(lastSale.invoice)}</p>
						<p>CAE {lastSale.invoice.cae}</p>
						{#if lastSale.invoice.isMock}
							<p class="mt-1 font-bold text-amber-600">COMPROBANTE SIMULADO — SIN VALIDEZ FISCAL</p>
						{/if}
					</div>
				{:else if lastSale.invoice}
					<p class="mt-4 text-center text-[10px] font-bold text-red-600">
						Comprobante pendiente — no se pudo emitir
					</p>
				{:else}
					<p class="mt-4 text-center text-[10px] text-gray-400">Documento no fiscal</p>
				{/if}
				{#if settings.ticketFooter}<p class="text-center text-[10px] text-gray-400 mt-1">{settings.ticketFooter}</p>{/if}
			</div>
			<div class="mt-4 flex gap-2 print:hidden">
				<button onclick={printTicket} class="flex-1 rounded-lg bg-gray-200 py-3 text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors">Imprimir</button>
				<button onclick={closeTicketAndReset} class="flex-1 rounded-lg bg-blue-700 py-3 text-sm font-semibold text-white hover:bg-blue-800 transition-colors">Siguiente (Enter)</button>
			</div>
		</div>
	</div>

{:else}
	<!-- ===================== POS PRINCIPAL ===================== -->
	<div class="flex flex-1 print:hidden">
		<!-- Panel izquierdo: búsqueda y resultados -->
		<div class="flex w-[55%] flex-col border-r bg-gray-50">
			<div class="border-b bg-white p-3">
				{#if consultarPrecio}
					<div class="mb-2 rounded-md bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-700">
						Modo consultar precio — los productos no se agregan al carrito · <button class="underline" onclick={() => { consultarPrecio = false; }}>Salir (F3)</button>
					</div>
				{/if}
				<div class="relative">
					<svg class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
					</svg>
					<input bind:this={searchInputEl} type="text"
						placeholder={consultarPrecio ? 'Escaneá o buscá para consultar precio...' : 'Escaneá código de barras o buscá por nombre...'}
						bind:value={searchQuery} oninput={onSearchInput} onkeydown={handleSearchKeydown}
						class="w-full rounded-lg border bg-gray-50 py-3 pl-10 pr-4 text-sm focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-200 focus:outline-none {consultarPrecio ? 'border-amber-300' : ''}"
						autofocus />
				</div>
				<p class="mt-1.5 text-[11px] text-gray-400">
					Enter=agregar · F2=cobrar · F3=consultar precio · F4=monto suelto · F6=retiro · F7=resúmenes · F8=limpiar · F1=atajos
				</p>
			</div>

			<div class="flex-1 overflow-y-auto p-3">
				{#if isSearching}
					<p class="mt-8 text-center text-sm text-gray-400">Buscando...</p>
				{:else if searchResults.length > 0}
					<div class="space-y-1">
						{#each searchResults as product, pi (product.id)}
							<button onclick={() => { if (consultarPrecio) return; addToCart(product); }}
								class="flex w-full items-center gap-3 rounded-lg bg-white p-3 text-left shadow-sm hover:bg-blue-50 hover:shadow transition-all {pi === 0 ? 'ring-2 ring-blue-200' : ''} {consultarPrecio ? 'cursor-default' : ''}">
								{#if product.imageUrl}
									<img src={product.imageUrl} alt={product.name} class="h-10 w-10 rounded-md object-cover flex-shrink-0" />
								{:else}
									<div class="flex h-10 w-10 items-center justify-center rounded-md bg-gray-100 flex-shrink-0">
										<svg class="h-5 w-5 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
									</div>
								{/if}
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-medium text-gray-900">{product.name}</p>
									<p class="text-xs text-gray-500">
										{product.sku}
										{#if product.barcode}<span class="text-gray-400"> · {product.barcode}</span>{/if}
									</p>
								</div>
								<div class="ml-3 text-right flex-shrink-0">
									<p class="text-sm font-bold text-gray-900">${formatMoney(product.price)}</p>
									<p class="text-[11px] {product.isLowStock ? 'text-red-500 font-medium' : product.stock > 0 ? 'text-green-600' : 'text-red-500'}">
										{product.stock > 0 ? `${product.stock} en stock` : 'Sin stock'}
										{#if product.isLowStock && product.stock > 0} (bajo){/if}
									</p>
								</div>
							</button>
						{/each}
					</div>
				{:else if searchQuery.length >= 2}
					<p class="mt-8 text-center text-sm text-gray-400">No se encontraron productos</p>
				{:else}
					<div class="flex h-full flex-col items-center justify-center text-gray-300">
						<svg class="mb-3 h-16 w-16" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z" />
						</svg>
						<p class="text-sm">Escaneá un producto o escribí para buscar</p>
					</div>
				{/if}
			</div>
		</div>

		<!-- Panel derecho: carrito -->
		<div class="flex w-[45%] flex-col bg-white">
			<div class="flex items-center justify-between border-b px-4 py-3">
				<h3 class="text-sm font-bold text-gray-900">
					Ticket {#if cart.length > 0}<span class="ml-1 text-xs font-normal text-gray-400">({cartItemCount} items)</span>{/if}
				</h3>
				<div class="flex items-center gap-2">
					<button onclick={() => { showMontoModal = true; }} class="text-xs text-blue-600 hover:text-blue-800" title="Monto suelto (F4)">+ Monto</button>
					{#if cart.length > 0}
						<button onclick={clearCart} class="text-xs text-red-500 hover:text-red-700">Limpiar (F8)</button>
					{/if}
				</div>
			</div>

			<div class="flex-1 overflow-y-auto">
				{#if cart.length === 0}
					<div class="flex h-full items-center justify-center"><p class="text-sm text-gray-300">Agregá productos al ticket</p></div>
				{:else}
					<div class="divide-y">
						{#each cart as item, i (i)}
							<div class="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
								<div class="min-w-0 flex-1">
									<p class="truncate text-sm font-medium text-gray-900">{item.description}</p>
									<p class="text-xs text-gray-400">${formatMoney(item.unitPrice)} c/u {#if !item.product}<span class="text-amber-500">(monto)</span>{/if}</p>
								</div>
								<div class="flex items-center gap-1.5">
									<button onclick={() => updateQuantity(i, item.quantity - 1)}
										class="flex h-7 w-7 items-center justify-center rounded-md border text-sm font-bold text-gray-600 hover:bg-gray-100 active:bg-gray-200">−</button>
									<input type="number" value={item.quantity} min="1"
										class="w-10 rounded border py-1 text-center text-sm focus:border-blue-400 focus:outline-none"
										onchange={(e) => { const v = parseInt((e.target as HTMLInputElement).value, 10); if (!isNaN(v)) updateQuantity(i, v); }} />
									<button onclick={() => updateQuantity(i, item.quantity + 1)}
										class="flex h-7 w-7 items-center justify-center rounded-md border text-sm font-bold text-gray-600 hover:bg-gray-100 active:bg-gray-200">+</button>
								</div>
								<span class="w-20 text-right text-sm font-bold text-gray-900">${formatMoney(item.unitPrice * item.quantity)}</span>
								<button onclick={() => removeFromCart(i)} class="ml-1 flex h-6 w-6 items-center justify-center rounded text-gray-300 hover:bg-red-50 hover:text-red-500" title="Quitar">
									<svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
								</button>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			{#if applicableOffers.length > 0}
				<div class="border-t bg-amber-50/90 px-4 py-2.5 space-y-1.5 border-amber-200">
					{#each applicableOffers as offer}
						{@const targetPrice = getOfferTargetPrice(offer)}
						<div class="flex items-center justify-between gap-2">
							<span class="text-xs text-amber-900">
								Oferta disponible: <strong>{offer.name}</strong> → <span class="font-bold text-sm text-amber-950">${formatMoney(targetPrice)}</span>
								{#if offer.discountType === 'PAY_X_GET_Y'}
									<span class="text-[11px] text-amber-700 ml-1 font-medium">(Pagás {offer.payQuantity} al precio actual)</span>
								{:else if offer.discountType === 'PERCENTAGE'}
									<span class="text-[11px] text-violet-700 ml-1 font-medium">({offer.discountPercent}% OFF)</span>
								{/if}
							</span>
							<button onclick={() => applyOffer(offer)}
								class="rounded bg-amber-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-amber-700 shadow-sm transition-colors">
								Aplicar
							</button>
						</div>
					{/each}
				</div>
			{/if}

			<div class="border-t">
				<div class="flex items-center justify-between bg-gray-900 px-5 py-4 text-white">
					<span class="text-lg font-bold">TOTAL</span>
					<span class="text-3xl font-black tabular-nums">${formatMoney(cartTotal)}</span>
				</div>
				<div class="flex gap-2 p-3">
					<button onclick={startPayment} disabled={cart.length === 0}
						class="flex-1 rounded-lg bg-green-600 py-3.5 text-base font-bold text-white hover:bg-green-700 active:bg-green-800 disabled:cursor-not-allowed disabled:opacity-40 transition-colors">
						Cobrar (F2)
					</button>
					<button onclick={() => { consultarPrecio = !consultarPrecio; }}
						class="rounded-lg border px-3 py-3.5 text-sm font-medium transition-colors {consultarPrecio ? 'bg-amber-100 border-amber-300 text-amber-800' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}"
						title="Consultar precio (F3)" aria-label="Consultar precio">
						<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A2 2 0 013 12V7a4 4 0 014-4z" /></svg>
					</button>
					<button onclick={openMovementModal}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50 active:bg-gray-100 transition-colors"
						title="Retiro / pago (F6)" aria-label="Retiro o pago desde caja">
						<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
						</svg>
					</button>
					<button onclick={openReports}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50 active:bg-gray-100 transition-colors"
						title="Resúmenes del día (F7)" aria-label="Resúmenes del día">
						<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
						</svg>
					</button>
					<button onclick={openCloseModal}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50 active:bg-gray-100 transition-colors"
						title="Cerrar caja" aria-label="Cerrar caja">
						<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
						</svg>
					</button>
				</div>
			</div>
		</div>
	</div>

	<!-- ===================== MODAL COBRAR ===================== -->
	{#if showPayModal}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 print:hidden" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => { if (e.target === e.currentTarget) showPayModal = false; }} onkeydown={(e) => { if (e.key === 'Escape') showPayModal = false; }}>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div class="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl" onclick={(e) => e.stopPropagation()}>
				<div class="mb-4 flex items-center justify-between">
					<h3 class="text-lg font-bold">Cobrar</h3>
					<button onclick={() => { showPayModal = false; focusSearch(); }} class="text-gray-400 hover:text-gray-600" aria-label="Cerrar modal">
						<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
					</button>
				</div>
				<div class="mb-4 rounded-lg bg-gray-900 px-4 py-3 text-center">
					<p class="text-xs text-gray-400">Total a cobrar</p>
					<p class="text-3xl font-black text-white tabular-nums">${formatMoney(totalToCharge())}</p>
					{#if cardSurcharge() > 0}
						<p class="text-[11px] text-amber-400">incluye recargo tarjeta ${formatMoney(cardSurcharge())} ({cardSurchargePercent}%)</p>
					{/if}
				</div>
				<div class="mb-4 flex gap-1 rounded-lg bg-gray-100 p-1">
					<button onclick={() => { payMode = 'CASH'; cashReceived = String(cartTotal); }} class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {payMode === 'CASH' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}">Efectivo</button>
					<button onclick={() => { payMode = 'CARD'; }} class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {payMode === 'CARD' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}">Tarjeta</button>
					<button onclick={() => { payMode = 'QR'; }} class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {payMode === 'QR' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}">QR</button>
					<button onclick={() => { payMode = 'SPLIT'; splitCash = ''; splitCard = ''; }} class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {payMode === 'SPLIT' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}">Mixto</button>
				</div>

				{#if payMode === 'CASH'}
					<div class="space-y-3">
						<div>
							<label for="pay-cash-input" class="mb-1 block text-xs font-medium text-gray-500">Efectivo recibido</label>
							<div class="relative">
								<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
								<input id="pay-cash-input" type="number" step="0.01" bind:value={cashReceived}
									class="w-full rounded-lg border py-3 pl-8 pr-4 text-lg font-bold focus:border-blue-500 focus:ring-2 focus:ring-blue-200 focus:outline-none"
									onkeydown={(e) => e.key === 'Enter' && confirmSale()} />
							</div>
						</div>
						{#if cashChange() > 0}
							<div class="rounded-lg bg-green-50 p-3 text-center">
								<p class="text-xs text-green-600">Vuelto</p>
								<p class="text-2xl font-black text-green-700">${formatMoney(cashChange())}</p>
							</div>
						{:else if cashChange() < 0}
							<p class="text-center text-sm text-red-600">Falta ${formatMoney(Math.abs(cashChange()))}</p>
						{/if}
					</div>
				{:else if payMode === 'CARD'}
					<div class="rounded-lg bg-blue-50 p-4 text-center">
						<p class="text-sm text-blue-700">Se cobrará <span class="font-bold">${formatMoney(totalToCharge())}</span> con tarjeta.</p>
						{#if cardSurcharge() > 0}
							<p class="text-xs text-blue-500 mt-1">Base ${formatMoney(cartTotal)} + recargo {cardSurchargePercent}% (${formatMoney(cardSurcharge())})</p>
						{/if}
					</div>
				{:else if payMode === 'QR'}
					<div class="rounded-lg bg-violet-50 p-4 text-center">
						<p class="text-sm text-violet-700">Se cobrará <span class="font-bold">${formatMoney(cartTotal)}</span> por QR.</p>
						<p class="mt-1 text-xs text-violet-500">Confirmá que el pago figure aprobado en la app antes de continuar.</p>
					</div>
				{:else}
					<div class="space-y-3">
						<div>
							<label for="split-cash" class="mb-1 block text-xs font-medium text-gray-500">Efectivo</label>
							<div class="relative">
								<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
								<input id="split-cash" type="number" step="0.01" bind:value={splitCash} placeholder="0.00"
									class="w-full rounded-lg border py-2.5 pl-8 pr-4 text-sm focus:border-blue-500 focus:outline-none"
									oninput={() => { splitCard = String(Math.max(0, cartTotal - (parseFloat(splitCash) || 0))); }} />
							</div>
						</div>
						<div>
							<label for="split-card" class="mb-1 block text-xs font-medium text-gray-500">Tarjeta</label>
							<div class="relative">
								<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
								<input id="split-card" type="number" step="0.01" bind:value={splitCard} placeholder="0.00"
									class="w-full rounded-lg border py-2.5 pl-8 pr-4 text-sm focus:border-blue-500 focus:outline-none"
									oninput={() => { splitCash = String(Math.max(0, cartTotal - (parseFloat(splitCard) || 0))); }} />
							</div>
						</div>
						{#if Math.abs(splitRemaining()) > 0.01}
							<p class="text-center text-xs text-red-500">
								{splitRemaining() > 0 ? `Faltan $${formatMoney(splitRemaining())}` : `Sobran $${formatMoney(Math.abs(splitRemaining()))}`}
							</p>
						{/if}
						{#if cardSurcharge() > 0}
							<p class="text-center text-xs text-blue-600">Recargo tarjeta {cardSurchargePercent}%: ${formatMoney(cardSurcharge())} → total ${formatMoney(totalToCharge())}</p>
						{/if}
					</div>
				{/if}

				{#if isPureCash}
					<label class="mt-4 flex cursor-pointer items-center gap-2 rounded-lg border p-3 hover:bg-gray-50">
						<input type="checkbox" bind:checked={emitFactura} class="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
						<span class="text-sm text-gray-700">Ticket detallado</span>
						<span class="ml-auto text-[10px] text-gray-400">Opcional</span>
					</label>
				{/if}

				{#if saleError}
					<div class="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{saleError}</div>
				{/if}

				<button onclick={confirmSale} disabled={!canConfirmSale() || isSaving}
					class="mt-4 w-full rounded-lg bg-green-600 py-3.5 text-base font-bold text-white hover:bg-green-700 active:bg-green-800 disabled:cursor-not-allowed disabled:opacity-40 transition-colors">
					{isSaving ? 'Registrando...' : 'Confirmar Venta (Enter)'}
				</button>
			</div>
		</div>
	{/if}

	<!-- ===================== MODAL RESUMENES ===================== -->
	{#if showReportsModal}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 print:hidden" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => { if (e.target === e.currentTarget) showReportsModal = false; }} onkeydown={(e) => { if (e.key === 'Escape') showReportsModal = false; }}>
			<!-- Sin stopPropagation: el overlay solo cierra cuando el click cae en el
			     overlay mismo (e.target === e.currentTarget). -->
			<div class="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
				<div class="mb-4 flex items-center justify-between">
					<h3 class="text-lg font-bold">Resúmenes</h3>
					<button onclick={() => { showReportsModal = false; focusSearch(); }} class="text-gray-400 hover:text-gray-600" aria-label="Cerrar">
						<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
					</button>
				</div>

				<div class="mb-4">
					<label for="report-date" class="mb-1 block text-xs font-medium text-gray-500">Día</label>
					<input id="report-date" type="date" bind:value={reportDate}
						class="w-full rounded-lg border px-3 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 focus:outline-none" />
				</div>

				<!-- Descarga directa: el endpoint responde con Content-Disposition. -->
				<div class="space-y-2">
					<a href={dayReportUrl('todas')} download
						class="flex w-full items-center justify-between rounded-lg bg-gray-900 px-4 py-3 text-sm font-semibold text-white hover:bg-gray-800 transition-colors">
						<span>Resumen del día</span>
						<span class="text-[11px] font-normal text-gray-400">todas las ventas</span>
					</a>
					<a href={dayReportUrl('detallado')} download
						class="flex w-full items-center justify-between rounded-lg border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-800 hover:bg-gray-50 transition-colors">
						<span>Resumen detallado</span>
						<span class="text-[11px] font-normal text-gray-400">tickets detallados</span>
					</a>
				</div>

				<p class="mt-3 text-[11px] text-gray-400">Se descargan en formato CSV, para abrir en Excel.</p>
			</div>
		</div>
	{/if}

	<!-- ===================== MODAL MONTO SUELTO ===================== -->
	{#if showMontoModal}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 print:hidden" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => { if (e.target === e.currentTarget) showMontoModal = false; }} onkeydown={(e) => { if (e.key === 'Escape') showMontoModal = false; }}>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div class="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" onclick={(e) => e.stopPropagation()}>
				<h3 class="mb-4 text-lg font-bold">Monto suelto</h3>
				<p class="mb-3 text-xs text-gray-500">Agregá un monto libre al ticket sin asociar a un producto.</p>
				<div class="space-y-3">
					<div>
						<label for="monto-desc" class="mb-1 block text-xs font-medium text-gray-500">Descripción</label>
						<input id="monto-desc" type="text" bind:value={montoDescription} placeholder="Ej: Servicio de hielo"
							class="w-full rounded-lg border px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
					</div>
					<div>
						<label for="monto-amount" class="mb-1 block text-xs font-medium text-gray-500">Monto ($)</label>
						<div class="relative">
							<span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
							<input id="monto-amount" type="number" step="0.01" min="0.01" bind:value={montoAmount} placeholder="0.00"
								class="w-full rounded-lg border py-2.5 pl-8 pr-4 text-sm focus:border-blue-500 focus:outline-none"
								onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addMontoSuelto(); }}} />
						</div>
					</div>
				</div>
				<div class="mt-4 flex gap-2">
					<button onclick={() => { showMontoModal = false; }} class="flex-1 rounded-lg bg-gray-100 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-200 transition-colors">Cancelar</button>
					<button onclick={addMontoSuelto} class="flex-1 rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors">Agregar</button>
				</div>
			</div>
		</div>
	{/if}

	<CajaCloseModal
		open={showCloseModal}
		channel="LOCAL"
		{token}
		onclose={() => { showCloseModal = false; }}
		onclosed={onSessionClosed}
	/>
	<CajaMovementModal
		open={showMovementModal}
		channel="LOCAL"
		{token}
		onclose={() => { showMovementModal = false; }}
	/>

	<!-- ===================== SHORTCUTS OVERLAY ===================== -->
	{#if showShortcuts}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 print:hidden" role="dialog" aria-modal="true" tabindex="-1" onclick={() => { showShortcuts = false; }} onkeydown={(e) => { if (e.key === 'Escape') showShortcuts = false; }}>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div class="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" onclick={(e) => e.stopPropagation()}>
				<h3 class="mb-4 text-lg font-bold">Atajos de teclado</h3>
				<div class="space-y-2 text-sm">
					<div class="flex justify-between"><span class="text-gray-600">Agregar producto</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">Enter</kbd></div>
					<div class="flex justify-between"><span class="text-gray-600">Cobrar</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">F2</kbd></div>
					<div class="flex justify-between"><span class="text-gray-600">Consultar precio</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">F3</kbd></div>
					<div class="flex justify-between"><span class="text-gray-600">Monto suelto</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">F4</kbd></div>
					<div class="flex justify-between"><span class="text-gray-600">Retiro / pago</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">F6</kbd></div>
					<div class="flex justify-between"><span class="text-gray-600">Resúmenes del día</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">F7</kbd></div>
					<div class="flex justify-between"><span class="text-gray-600">Limpiar carrito</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">F8</kbd></div>
					<div class="flex justify-between"><span class="text-gray-600">Cancelar / cerrar</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">Esc</kbd></div>
					<div class="flex justify-between"><span class="text-gray-600">Atajos</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">F1</kbd></div>
				</div>
				<button onclick={() => { showShortcuts = false; }} class="mt-4 w-full rounded-lg bg-gray-100 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-200 transition-colors">Cerrar (Esc)</button>
			</div>
		</div>
	{/if}
{/if}

<style>
	@media print {
		:global(body) { background: white !important; }
		:global(header), .print\:hidden { display: none !important; }
	}
</style>
