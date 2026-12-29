<script lang="ts">
	import { requestKeyFor, type RequestKey } from '$lib/checkout-guards';
	import { isValidCashAmount } from '$lib/cash-session-guards';
	import { isVariableSku, VARIABLE_SKUS, type VariableSku } from '$lib/pos-sale-lines';
	import { checkoutPayments, portions, priceCart, saleItem, setLinePrice, splitRemainder, unitIncrease, type CartItem } from '$lib/caja-checkout';
	import type { PageData } from './$types';
	import {
		posService,
		type PosProduct,
		type SaleResponse,
		type DebtClient,
		type PosPayment
	} from '$lib/services/pos.service';
	import ConfirmDialog from '$lib/components/confirm-dialog.svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import CajaMovementModal from '$lib/components/caja/caja-movement-modal.svelte';
	import CajaMovementTicket from '$lib/components/caja/caja-movement-ticket.svelte';
	import type { MovementVoucher } from '$lib/cash-voucher';
	import CajaCloseModal from '$lib/components/caja/caja-close-modal.svelte';
	import CajaOpenScreen from '$lib/components/caja/caja-open-screen.svelte';
	import CajaTicket from '$lib/components/caja/caja-ticket.svelte';
	import DebtClientPicker from '$lib/components/caja/debt-client.svelte';
	import Accounts from '$lib/components/deudores/accounts.svelte';
	import type { DebtorOrder } from '$lib/deudores';
	import BookUserIcon from '@lucide/svelte/icons/book-user';
	import type { Register } from '$lib/services/deudores.service';
	import DebtCollection from '$lib/components/caja/debt-collection.svelte';
	import MoneyInput from '$lib/components/caja/money-input.svelte';
	import QtyStepper from '$lib/components/caja/qty-stepper.svelte';
	import { Cart } from '$lib/caja-cart.svelte';
	import { onMount } from 'svelte';
	import { isBarcodeQuery } from '$lib/barcode-query';
	import { todayInArgentina } from '$lib/pos-invoicing';
	import { docNumber } from '$lib/day-report';
	import { applyOffersToCart, effectiveOfferPrice, offerAvailableStock } from '$lib/pos-offers';
	import {
		cashStatus,
		computeCardSurcharge,
		parseOptionalSurchargePercent
	} from '$lib/pos-cash';
	import { formatMoney, formatDateTime } from '$lib/format-price';
	import { PAYMENT_LABELS } from '$lib/labels';
	import ReceiptIcon from '@lucide/svelte/icons/receipt';
	import PrinterIcon from '@lucide/svelte/icons/printer';
	import { invalidateAll } from '$app/navigation';
	import SearchIcon from '@lucide/svelte/icons/search';
	import ImageIcon from '@lucide/svelte/icons/image';
	import QrCodeIcon from '@lucide/svelte/icons/qr-code';
	import XIcon from '@lucide/svelte/icons/x';
	import TagIcon from '@lucide/svelte/icons/tag';
	import CircleMinusIcon from '@lucide/svelte/icons/circle-minus';
	import FileTextIcon from '@lucide/svelte/icons/file-text';
	import LockIcon from '@lucide/svelte/icons/lock';

	let { data }: { data: PageData } = $props();

	type Offer = PageData['offers'][number];

	const settings = $derived(data.settings);

	// On a failed session read keep the last known session so the ticket in progress stays visible;
	// the next focus reload (invalidateAll) recovers.
	let knownSession: PageData['session'] = null;
	const session = $derived.by(() => {
		if (!data.sessionError) knownSession = data.session;
		return knownSession;
	});

	// --- Estado ---
	let consultarPrecio = $state(false);
	function toggleConsultarPrecio() {
		consultarPrecio = !consultarPrecio;
		cart.query = '';
		cart.results = [];
		focusSearch();
	}

	// Tickets de la caja
	let showTicketsModal = $state(false);
	let sessionTickets = $state<SaleResponse[]>([]);
	let isLoadingTickets = $state(false);

	async function openTickets() {
		showTicketsModal = true;
		isLoadingTickets = true;
		try {
			sessionTickets = await posService.getSessionSales('LOCAL', undefined, data.cajaNumber || 1);
		} catch {
			sessionTickets = [];
		} finally {
			isLoadingTickets = false;
		}
	}

	function viewTicket(ticket: SaleResponse) {
		lastSale = ticket;
		lastCashReceived = 0;
		showTicketsModal = false;
		showTicket = true;
	}

	function printTicketDirectly(ticket: SaleResponse) {
		viewTicket(ticket);
		setTimeout(() => window.print(), 100);
	}

	// Venta mayorista en esta misma caja (el cajón es uno solo). Vuelve a minorista
	// después de cada venta: olvidarse el modo prendido es vender barato.
	let wholesale = $state(false);
	const linePrice = (p: PosProduct, useWholesale = wholesale) =>
		Number(useWholesale && Number(p.wholesalePrice) > 0 ? p.wholesalePrice : p.price);
	// Sin precio mayorista cargado: se cobra el minorista, pero el cajero tiene que verlo.
	const missingWholesale = (p: PosProduct | null) => wholesale && !!p && Number(p.wholesalePrice) <= 0;
	// Last query whose search resolved, and an Enter pressed before it resolved.
	let barcodeError = $state('');
	let barcodeTimer: ReturnType<typeof setTimeout>;
	let resolvedQuery = '';
	let enterPending = false;
	function parseSearch(raw: string) {
		const match = /^(\d{1,3})\*(.*)$/.exec(raw);
		return { term: match ? match[2].trim() : raw, quantity: Math.max(1, Number(match?.[1] ?? 1)) };
	}

	const cart = new Cart<PosProduct, CartItem>(async (raw) => {
		const { term } = parseSearch(raw);
		return term ? await posService.searchProducts(term) : [];
	}, (results, query) => {
		resolvedQuery = query;
		const pending = enterPending;
		enterPending = false;
		// Escáner: un barcode con un único resultado se agrega solo.
		if (isBarcodeQuery(parseSearch(query).term) && results.length === 1 && !consultarPrecio) addToCart(results[0], query);
		else if (isBarcodeQuery(parseSearch(query).term) && results.length === 0) {
			searchInputEl?.select();
			barcodeError = `Código no encontrado: ${query}`;
			clearTimeout(barcodeTimer);
			barcodeTimer = setTimeout(() => (barcodeError = ''), 4000);
		}
		else if (consultarPrecio) searchInputEl?.select();
		else if (pending && query === cart.query.trim()) addEnterTarget();
	});
	let searchInputEl = $state<HTMLInputElement | null>(null);
	onMount(() => {
		const stop = cart.persist('erp:caja-local-cart', (p, line) => {
			setLinePrice(line, linePrice(p, !!line.wholesale));
			return line.unitPrice;
		});
		wholesale = cart.items.some((i) => i.wholesale);
		return stop;
	});

	function normalizeText(text: string): string {
		return text
			.toLowerCase()
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.trim();
	}

	const isPromoQuery = $derived(/^(promo|combo|oferta)/i.test(cart.query.trim()));

	const matchingOffers = $derived.by(() => {
		const q = cart.query.trim();
		if (q.length < 2 || isBarcodeQuery(q)) return [];
		const nq = normalizeText(q);
		const matchesAnyPromoKeyword = /^(promo|promos|combo|combos|oferta|ofertas)$/i.test(q);
		return (offers as Offer[]).filter((o) => {
			if (!o.isActive && (o as any).isActive !== undefined) return false;
			if (matchesAnyPromoKeyword) return true;
			const name = normalizeText(o.name ?? '');
			if (name.includes(nq)) return true;
			return o.items?.some((i) => {
				const pName = normalizeText(i.product?.name ?? '');
				return pName.includes(nq);
			});
		});
	});

	const enterTarget = $derived.by(() => {
		if (matchingOffers.length > 0 && (isPromoQuery || cart.results.length === 0)) {
			return { type: 'offer' as const, item: matchingOffers[0] };
		}
		if (cart.results.length > 0) {
			return { type: 'product' as const, item: cart.results[0] };
		}
		if (matchingOffers.length > 0) {
			return { type: 'offer' as const, item: matchingOffers[0] };
		}
		return null;
	});

	// Producto temporal (F4 o código 2 + Enter): nombre, cantidad y precio libres, sin catálogo.
	const TEMP_PRODUCT_CODE = '2';
	let showMontoModal = $state(false);
	let montoDescription = $state('');
	let montoQty = $state('');
	let montoAmount = $state('');
	let portion = $state<VariableSku | null>(null);
	let portionAmount = $state('');
	let editing = $state<number | null>(null);
	let newPrice = $state('');
	let reason = $state('');
	let accounts = $state<Register | null>(null);
	let accountsInitialClient = $state('');
	let returnToDebtor = $state<{ register: Register; clientId: string } | null>(null);
	let accountSaving = $state(false);
	let accountKey = $state<RequestKey | null>(null);
	let collection = $state<Register | null>(null);
	let collectionKey = $state<RequestKey | null>(null);
	let client = $state<DebtClient | null>(null);

	// Cobro modal
	let showPayModal = $state(false);
	let payMode = $state<PosPayment['method'] | 'SPLIT'>('CASH');
	let cashReceived = $state('');
	let cashInput = $state<HTMLInputElement | null>(null);
	const SURCHARGE_PRESETS = [5, 10, 15] as const;
	const SPLIT_PAIRS = [
		{ id: 'CASH_CARD', first: 'CASH', second: 'CARD', label: 'Efectivo + Tarjeta' },
		{ id: 'CASH_QR', first: 'CASH', second: 'QR', label: 'Efectivo + QR' },
		{ id: 'CARD_QR', first: 'CARD', second: 'QR', label: 'Tarjeta + QR' },
		{ id: 'CASH_ACCOUNT', first: 'CASH', second: 'ACCOUNT', label: 'Efectivo + Cuenta' },
		{ id: 'CARD_ACCOUNT', first: 'CARD', second: 'ACCOUNT', label: 'Tarjeta + Cuenta' },
		{ id: 'QR_ACCOUNT', first: 'QR', second: 'ACCOUNT', label: 'QR + Cuenta' }
	] as const;
	type SplitPairId = (typeof SPLIT_PAIRS)[number]['id'];

	let splitPairId = $state<SplitPairId>('CASH_CARD');
	let splitFirst = $state('');
	let splitSecond = $state('');
	let emitFactura = $state(false);
	let applyCardSurcharge = $state(false);
	let surchargePercentInput = $state('10');
	let saleError = $state('');
	let isSaving = $state(false);

	// Ticket post-venta
	let lastSale = $state<SaleResponse | null>(null);
	let showTicket = $state(false);
	let lastCashReceived = $state(0);

	// Cerrar caja / retiros
	let showCloseModal = $state(false);
	let showMovementModal = $state(false);
	let activeMovementVoucher = $state<MovementVoucher | null>(null);

	function openMovementVoucher(voucher: MovementVoucher) {
		showMovementModal = false;
		activeMovementVoucher = voucher;
		setTimeout(() => window.print(), 100);
	}

	function closeMovementVoucher() {
		activeMovementVoucher = null;
		focusSearch();
	}

	let showShortcuts = $state(false);

	// Resúmenes del día
	let showReportsModal = $state(false);
	let reportDate = $state(todayInArgentina());

	function openReports() {
		reportDate = todayInArgentina();
		showReportsModal = true;
	}

	const reportQuery = $derived(`date=${encodeURIComponent(reportDate)}&caja=${data.cajaNumber || 1}`);

	const SHORTCUTS = [
		['Cantidad antes del código o nombre', 'N*'],
		['Cantidad del último producto', '+/-'],
		['Eliminar último producto', 'Supr'],
		['Efectivo / Tarjeta / QR / Mixto', 'Alt+E/T/Q/M'],
		['Imprimir ticket', 'Enter o P'],
		['Agregar producto', 'Enter'],
		['Cobrar', 'F2'],
		['Consultar precio', 'F3'],
		['Producto temporal', 'F4 o 2 + Enter'],
		['Tickets de la caja', 'F5'],
		['Retiro / pago', 'F6'],
		['Resúmenes del día', 'F7'],
		['Limpiar carrito', 'F8'],
		['Minorista / mayorista', 'F9'],
		['Cancelar / cerrar', 'Esc'],
		['Atajos', 'F1']
	];

	// --- Derivados ---
	// --- Ofertas (se aplican solas; el cajero solo las ve) ---
	// Aplican a ambos públicos (minorista y mayorista).
	const offers = $derived(data.offers ?? []);

	const splitPair = $derived(SPLIT_PAIRS.find((p) => p.id === splitPairId) ?? SPLIT_PAIRS[0]);
	const roundCent = (n: number) => Math.round(n * 100) / 100;

	// ponytail: por defecto las ofertas solo aplican en efectivo (CASH). Al abrir
	// el modal de cobro, los medios activos recalculan las ofertas aplicables.
	const activePayMethods = $derived.by((): string | string[] => {
		if (!showPayModal) return 'CASH';
		if (payMode !== 'SPLIT') return payMode;
		const a1 = parseFloat(splitFirst) || 0;
		const a2 = parseFloat(splitSecond) || 0;
		if (a1 > 0 && a2 <= 0) return [splitPair.first];
		if (a2 > 0 && a1 <= 0) return [splitPair.second];
		return [splitPair.first, splitPair.second];
	});

	// El carrito guarda SIEMPRE precio de lista. Estas son las líneas que se cobran.
	const priced = $derived(priceCart(cart.items, offers, activePayMethods));
	const priceBase = $derived(editing === null ? 0 : priced.rows[editing].unit);
	const increase = $derived(unitIncrease(priceBase, Number(newPrice)));
	const appliedOffers = $derived(priced.applied);
	const offerDiscount = $derived(priced.applied.reduce((sum, a) => sum + a.discount, 0));

	const cashPriced = $derived(applyOffersToCart(cart.items, offers, 'CASH'));
	const missingWholesaleCount = $derived(cart.items.filter((i) => missingWholesale(i.product)).length);
	const isCashOnlyMethod = $derived(
		activePayMethods === 'CASH' ||
			(Array.isArray(activePayMethods) &&
				activePayMethods.length === 1 &&
				activePayMethods[0] === 'CASH')
	);
	const hasExcludedCashOffers = $derived(!isCashOnlyMethod && cashPriced.applied.length > appliedOffers.length);

	const cartTotal = $derived(priced.total);
	const cartItemCount = $derived(cart.items.reduce((sum, item) => sum + item.quantity, 0));

	const cash = $derived(cashStatus(String(cashReceived ?? ''), cartTotal));

	const splitRemaining = $derived(
		cartTotal - (parseFloat(splitFirst) || 0) - (parseFloat(splitSecond) || 0)
	);

	const defaultSurchargePercent = $derived(Number(settings.cardSurchargePercent ?? 10));

	const cardBaseAmount = $derived(
		payMode === 'CARD'
			? cartTotal
			: payMode === 'SPLIT'
				? splitPair.first === 'CARD'
					? parseFloat(splitFirst) || 0
					: splitPair.second === 'CARD'
						? parseFloat(splitSecond) || 0
						: 0
				: 0
	);

	const needsSurchargeDecision = $derived(
		payMode === 'CARD' ||
			(payMode === 'SPLIT' && (splitPair.first === 'CARD' || splitPair.second === 'CARD'))
	);

	const surchargeParsed = $derived(
		parseOptionalSurchargePercent(
			needsSurchargeDecision && applyCardSurcharge,
			surchargePercentInput
		)
	);

	const activeSurchargePercent = $derived(surchargeParsed.percent);

	// Recargo opcional y variable sobre la porción cobrada con tarjeta.
	const cardSurcharge = $derived(
		computeCardSurcharge(
			cardBaseAmount,
			activeSurchargePercent,
			needsSurchargeDecision && applyCardSurcharge && surchargeParsed.valid
		)
	);

	const totalToCharge = $derived(cartTotal + cardSurcharge);

	// Cobro 100% en efectivo. Solo en ese caso el operador decide el tipo de ticket;
	// con cualquier tramo electrónico el servidor lo resuelve por su cuenta.
	const isPureCash = $derived(
		payMode === 'CASH' ||
			(payMode === 'SPLIT' && splitPair.first === 'CASH' && (parseFloat(splitSecond) || 0) <= 0)
	);

	const credit = $derived(payMode === 'ACCOUNT' ? cartTotal :
		payMode === 'SPLIT' && splitPair.second === 'ACCOUNT' ? Number(splitSecond) || 0 : 0);
	const payment = $derived(checkoutPayments(cartTotal, payMode === 'SPLIT'
		? [{ method: splitPair.first, amount: Number(splitFirst ?? 0) },
			{ method: splitPair.second, amount: Number(splitSecond ?? 0) }]
		: [{ method: payMode, amount: cartTotal }], client?.id));
	const canConfirmSale = $derived(cart.items.length > 0 && payment && surchargeParsed.valid &&
		(payMode !== 'CASH' || cash.kind === 'exact' || cash.kind === 'change'));

	// --- Sesión de caja ---
	function onSessionClosed() {
		showCloseModal = false;
		invalidateAll();
	}

	// --- Carrito ---
	function addPortion() {
		const unitPrice = Number(portionAmount);
		if (!portion || !isValidCashAmount(unitPrice, true)) return;
		cart.items.push({ product: null, variableSku: portion, description: portions[portion], unitPrice, quantity: 1 });
		portion = null;
	}

	function editPrice(index: number) {
		editing = index;
		const item = cart.items[index];
		newPrice = String(roundCent(priceBase + (item.unitSurcharge ?? 0)));
		reason = item.tenPercent ? '' : (item.surchargeReason ?? '');
	}

	function savePrice(reset = false) {
		if (editing === null || (!reset && (!increase || !reason.trim()))) return;
		const item = cart.items[editing];
		item.unitSurcharge = reset ? undefined : increase;
		item.surchargeReason = reset ? undefined : reason.trim();
		item.tenPercent = false;
		editing = null;
	}

	// Last scanned product: highlighted and scrolled into view so the cashier sees it landed.
	let lastAddedId = $state<string | null>(null);
	function showAdded(id: string) {
		lastAddedId = id;
		setTimeout(() => document.querySelector(`[data-line-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
	}

	function addToCart(product: PosProduct, clearOnlyIfQuery?: string) {
		if (consultarPrecio) return;
		if (isVariableSku(product.sku)) {
			portionAmount = '';
			portion = product.sku;
			cart.query = '';
			cart.results = [];
			return;
		}
		const { quantity } = parseSearch(cart.query.trim());
		const existing = cart.items.find((item) => item.product?.id === product.id);
		if (existing) existing.quantity += quantity - 1; // Cart.add adds one more.
		cart.add(product, {
			product, quantity, description: product.name, unitPrice: linePrice(product),
			wholesale: wholesale && Number(product.wholesalePrice) > 0
		}, clearOnlyIfQuery);
		showAdded(product.id);
		focusSearch();
	}

	function addOfferToCart(offer: Offer) {
		if (consultarPrecio) return;
		for (const oi of offer.items ?? []) {
			if (!oi.product) continue;
			const p = oi.product as any;
			const defaultPrice = p.prices?.find((pr: any) => pr.priceTier?.isDefault)?.price ?? null;
			const mayoristaPrice = p.prices?.find((pr: any) => pr.priceTier?.name === 'Mayorista')?.price ?? null;
			const posProduct: PosProduct = {
				id: p.id,
				name: p.name,
				sku: p.sku ?? null,
				barcode: p.barcode ?? null,
				imageUrl: p.imageUrl ?? null,
				unitLabel: p.unitLabel ?? 'u',
				stock: p.inventory?.quantity ?? 0,
				minStock: p.minStock ?? 0,
				isLowStock: false,
				price: defaultPrice,
				wholesalePrice: mayoristaPrice
			};
			const existing = cart.items.find((it) => it.product?.id === p.id);
			if (existing) {
				existing.quantity += oi.quantity;
			} else {
				cart.items.push({
					product: posProduct,
					quantity: oi.quantity,
					description: p.name,
					unitPrice: linePrice(posProduct),
					wholesale: wholesale && Number(posProduct.wholesalePrice) > 0
				});
			}
		}
		cart.query = '';
		cart.results = [];
		const last = offer.items?.findLast((oi) => oi.product)?.product as { id: string } | undefined;
		if (last) showAdded(last.id);
		focusSearch();
	}

	// Re-precia lo que ya está en el ticket; los temporales mantienen su precio.
	function setWholesale(value: boolean) {
		wholesale = value;
		for (const item of cart.items) setLineWholesale(item, value);
		focusSearch();
	}

	function setLineWholesale(item: CartItem, value: boolean) {
		if (!item.product) return;
		item.wholesale = value && Number(item.product.wholesalePrice) > 0;
		setLinePrice(item, linePrice(item.product, item.wholesale));
	}

	// Cierra el diálogo; el foco vuelve al buscador por refocusSearch.
	function addMontoSuelto() {
		const amount = parseFloat(montoAmount);
		const qty = Number(montoQty);
		// Enter submits the form: an empty current field keeps the cursor there (no accidental
		// double Enter skips it); otherwise jump to the first incomplete field, no mouse needed.
		const invalid = {
			'monto-desc': !montoDescription.trim(),
			'monto-qty': !Number.isInteger(qty) || qty < 1,
			'monto-amount': isNaN(amount) || amount <= 0
		};
		const current = document.activeElement?.id as keyof typeof invalid | undefined;
		const missing = current && invalid[current] ? current
			: (Object.keys(invalid) as (keyof typeof invalid)[]).find((id) => invalid[id]);
		if (missing) {
			const field = document.getElementById(missing) as HTMLInputElement | null;
			field?.focus();
			field?.select();
			return;
		}
		cart.items.push({ product: null, quantity: qty, description: montoDescription.trim(), unitPrice: amount });
		showMontoModal = false;
		montoDescription = '';
		montoQty = '';
		montoAmount = '';
	}

	let confirmClear = $state(false);
	const dialogOpen = $derived(confirmClear || showPayModal || showMontoModal || showReportsModal || showTicketsModal || showShortcuts || showCloseModal || showMovementModal || !!accounts || !!collection || !!portion || editing !== null);
	let prevCanFocus = false;
	$effect(() => {
		const canFocus = Boolean(session && !dialogOpen && !showTicket && !activeMovementVoucher);
		if (canFocus && !prevCanFocus) searchInputEl?.focus();
		prevCanFocus = canFocus;
	});

	function clearCart() {
		if (cart.items.length > 1 && !confirmClear) {
			confirmClear = true;
			return;
		}
		confirmClear = false;
		cart.clear();
		saleKey = null;
		focusSearch();
	}

	function focusSearch() { setTimeout(() => searchInputEl?.focus(), 50); }

	// Al cerrar cualquier diálogo de la página, el foco vuelve al buscador (ahí tipea el escáner).
	function refocusSearch(e: Event) {
		e.preventDefault();
		focusSearch();
	}

	// --- Cobrar ---
	// Idempotency key bound to the exact payload: retrying the same sale after a timeout keeps
	// the key (the server returns the booked sale); any change to the sale gets a new key.
	let saleKey: RequestKey | null = null;
	function startPayment() {
		if (cart.items.length === 0) return;
		saleError = ''; payMode = 'CASH'; cashReceived = '';
		client = null;
		splitPairId = 'CASH_CARD'; splitFirst = ''; splitSecond = '';
		emitFactura = false; applyCardSurcharge = false;
		surchargePercentInput = String(defaultSurchargePercent);
		showPayModal = true;
	}

	function selectSplitPair(id: SplitPairId) {
		splitPairId = id;
		if (splitFirst !== '') updateSplit('first', splitFirst);
	}

	function updateSplit(side: 'first' | 'second', value: string) {
		const other = side === 'first' ? 'second' : 'first';
		const remaining = splitRemainder(cart.items, offers, Number(value), splitPair[side], splitPair[other]);
		splitFirst = side === 'first' ? value : String(remaining);
		splitSecond = side === 'second' ? value : String(remaining);
	}

	function selectSurchargePreset(pct: number) {
		if (applyCardSurcharge && surchargeParsed.valid && activeSurchargePercent === pct) {
			applyCardSurcharge = false;
			return;
		}
		surchargePercentInput = String(pct);
		applyCardSurcharge = true;
	}

	function focusCashInput(e: Event) {
		e.preventDefault();
		requestAnimationFrame(() => { cashInput?.select(); cashInput?.focus(); });
	}

	async function confirmSale() {
		if (isSaving || !canConfirmSale || !payment) return;
		isSaving = true; saleError = '';

		const sale = {
			items: cart.items.map(saleItem),
			...payment,
			// Solo aplica al efectivo puro: el servidor ignora este flag cuando
			// entra un cobro electrónico.
			emitInvoice: isPureCash ? emitFactura : undefined,
			cardSurchargePercent:
				cardBaseAmount > 0 && applyCardSurcharge ? activeSurchargePercent : 0,
			wholesale,
			split: payMode === 'SPLIT',
			cajaNumber: data.cajaNumber || 1,
		};
		saleKey = requestKeyFor(saleKey, sale);

		try {
			lastSale = await posService.createSale({ ...sale, clientRequestId: saleKey.id });
			if (sale.clientId && client && !lastSale.client) lastSale.client = { name: client.name };
			lastCashReceived = payMode === 'CASH' ? (parseFloat(cashReceived) || 0) : 0;
			showPayModal = false; showTicket = true; cart.clear(); saleKey = null; wholesale = false;
			// El POS queda abierto todo el día: sin esto, una oferta creada por el admin
			// recién aparece cuando alguien recarga la pantalla.
			invalidateAll();
		} catch (err) {
			saleError = err instanceof Error ? err.message : 'Error al registrar la venta.';
		} finally { isSaving = false; }
	}

	function openDebtorTicket(order: DebtorOrder, autoPrint: boolean, clientId: string) {
		returnToDebtor = accounts ? { register: accounts, clientId } : null;
		accounts = null;
		lastSale = order;
		lastCashReceived = 0;
		showTicket = true;
		if (autoPrint) setTimeout(() => window.print(), 100);
	}

	function closeTicketAndReset() {
		showTicket = false;
		lastSale = null;
		if (returnToDebtor) {
			accountsInitialClient = returnToDebtor.clientId;
			accounts = returnToDebtor.register;
			returnToDebtor = null;
			return;
		}
		focusSearch();
	}

	// --- Keyboard shortcuts ---
	function handleGlobalKeydown(e: KeyboardEvent) {
		// Con un diálogo abierto no corre ningún atajo. Esc lo cierra bits-ui, que lo marca
		// con preventDefault antes de llegar acá (así no limpia además la búsqueda).
		if (e.defaultPrevented) return;
		// F keys never reach the browser (F5 would reload and drop the cart), even with a dialog open.
		if (/^F\d+$/.test(e.key)) e.preventDefault();
		if (showPayModal && e.altKey) {
			const shortcut = document.querySelector<HTMLButtonElement>(`button[data-payment-key="${CSS.escape(e.key.toLowerCase())}"]`);
			if (shortcut) { e.preventDefault(); shortcut.click(); }
		}
		if (dialogOpen) return;
		if (activeMovementVoucher) {
			if (e.key === 'Escape') { e.preventDefault(); closeMovementVoucher(); }
			return;
		}
		if (showTicket) {
			// Enter imprime (repeat: el Enter que confirmó el cobro no dispara la impresión); Esc pasa a la siguiente venta.
			if ((e.key === 'Enter' || e.key.toLowerCase() === 'p') && !e.repeat && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
				e.preventDefault();
				window.print();
			}
			if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); closeTicketAndReset(); }
			return;
		}
		if (!cart.query.trim() && cart.items.length && (e.target === searchInputEl || e.target === document.body)
			&& ['+', '-', 'Delete'].includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
			e.preventDefault();
			if (e.repeat) return;
			const last = cart.items.length - 1;
			if (e.key === 'Delete') cart.remove(last);
			else if (!cart.items[last].variableSku) cart.setQuantity(last, e.key === '+' ? cart.items[last].quantity + 1 : Math.max(1, cart.items[last].quantity - 1));
			return;
		}
		if (e.key === 'F1') { e.preventDefault(); showShortcuts = !showShortcuts; }
		if (e.key === 'F2') { e.preventDefault(); startPayment(); }
		if (e.key === 'F3') { e.preventDefault(); toggleConsultarPrecio(); }
		if (e.key === 'F5') { e.preventDefault(); openTickets(); }
		if (e.key === 'F4') { e.preventDefault(); showMontoModal = true; }
		if (e.key === 'F6') { e.preventDefault(); showMovementModal = true; }
		if (e.key === 'F7') { e.preventDefault(); openReports(); }
		if (e.key === 'Escape') { e.preventDefault(); if (cart.query) { cart.query = ''; cart.results = []; } }
		if (e.key === 'F8') { e.preventDefault(); clearCart(); }
		if (e.key === 'F9') { e.preventDefault(); setWholesale(!wholesale); }
	}

	function handleSearchKeydown(e: KeyboardEvent) {
		if (consultarPrecio && cart.results.length > 0 && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
			if (searchInputEl && searchInputEl.selectionStart === searchInputEl.selectionEnd && cart.query.length >= 8) {
				cart.query = '';
			}
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			if (consultarPrecio) {
				searchInputEl?.select();
				return;
			}
			if (cart.query.trim() === TEMP_PRODUCT_CODE) {
				// debounceSearch con query vacía cancela la búsqueda de "2" que quedó en vuelo.
				cart.query = '';
				cart.debounceSearch(0);
				showMontoModal = true;
			} else if (cart.query.trim() === '' && cart.items.length > 0) {
				// Enter con el buscador vacío cobra directo en efectivo exacto. Así funcionaba
				// antes: el Enter burbujeaba al handler global, que ya veía el cobro abierto.
				startPayment();
				confirmSale();
			} else if (cart.isSearching || cart.query.trim() !== resolvedQuery) {
				// Results are stale (search pending or in flight): act when this query resolves.
				enterPending = true;
			} else {
				addEnterTarget();
			}
		}
	}

	function addEnterTarget() {
		if (enterTarget?.type === 'offer') addOfferToCart(enterTarget.item);
		else if (enterTarget?.type === 'product') addToCart(enterTarget.item);
	}
</script>

<!-- Re-carga al volver el foco: el POS queda abierto todo el día y así ve las ofertas nuevas. -->
<svelte:window
	onkeydown={handleGlobalKeydown}
	onfocus={() => invalidateAll()}
	onbeforeunload={(e) => { if (cart.items.length > 0) e.preventDefault(); }}
/>

{#if data.sessionError}
	<div role="status" class="pointer-events-none fixed top-12 left-1/2 z-50 -translate-x-1/2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800 shadow-sm print:hidden">{data.sessionError}</div>
{/if}

{#if !session}
	<CajaOpenScreen title={`Abrir Caja ${data.cajaNumber || 1}`} cajaNumber={data.cajaNumber || 1} />

{:else if activeMovementVoucher}
	<CajaMovementTicket {settings} voucher={activeMovementVoucher} onclose={closeMovementVoucher} />

{:else if showTicket && lastSale}
	<!-- ===================== TICKET POST-VENTA ===================== -->
	<div class="flex flex-1 justify-center bg-gray-100 overflow-y-auto p-4 md:py-8 print:block print:bg-white print:p-0 print:overflow-visible">
		<div class="w-full max-w-sm my-auto pb-4 print:max-w-none print:my-0 print:pb-0">
			<div class="mb-3 flex gap-2 print:hidden">
				<button onclick={() => window.print()} class="flex items-center justify-center gap-1.5 flex-1 rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors shadow-xs">
					<PrinterIcon class="h-4 w-4" />
					Imprimir (Enter)
				</button>
				<button onclick={closeTicketAndReset} class="flex-1 rounded-lg bg-gray-200 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors shadow-xs">
					{returnToDebtor ? 'Volver a deudor (Esc)' : 'Siguiente (Esc)'}
				</button>
			</div>
			<CajaTicket {settings} label={lastSale.channel === 'DISTRIBUIDORA' ? 'Pedido' : 'Ticket'} doc={lastSale}>
				{#if lastSale.payments.some((p) => p.method === 'ACCOUNT' || Number(p.surcharge) > 0)}
					<div class="flex justify-between text-sm font-bold mt-1">
						<span>TOTAL COBRADO</span><span>{formatMoney(lastSale.payments.reduce((s, p) => p.method === 'ACCOUNT' ? s : s + Number(p.amount), 0))}</span>
					</div>
				{/if}
				{#if lastCashReceived > Number(lastSale.total)}
					<div class="flex justify-between text-xs font-bold text-green-700 mt-1">
						<span>Vuelto</span><span>{formatMoney(lastCashReceived - Number(lastSale.total))}</span>
					</div>
				{/if}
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
			</CajaTicket>
			<div class="sticky bottom-2 z-10 mt-4 flex gap-2 print:hidden bg-gray-100/95 backdrop-blur p-1 rounded-lg">
				<button onclick={() => window.print()} class="flex items-center justify-center gap-1.5 flex-1 rounded-lg bg-blue-700 py-3 text-sm font-semibold text-white hover:bg-blue-800 transition-colors shadow-xs">
					<PrinterIcon class="h-4 w-4" />
					Imprimir (Enter)
				</button>
				<button onclick={closeTicketAndReset} class="flex-1 rounded-lg bg-gray-200 py-3 text-sm font-medium text-gray-700 hover:bg-gray-300 transition-colors shadow-xs">
					{returnToDebtor ? 'Volver a deudor (Esc)' : 'Siguiente (Esc)'}
				</button>
			</div>
		</div>
	</div>

{:else}
	<!-- ===================== POS PRINCIPAL ===================== -->
	<!-- data-wholesale también lo lee el header del layout (group-has) para teñirse. -->
	<div class="flex flex-1 print:hidden" data-wholesale={wholesale || undefined}>
		<!-- Panel izquierdo: búsqueda y resultados -->
		<div class="flex w-[40%] flex-col border-r {wholesale ? 'border-amber-300 bg-amber-100' : 'bg-gray-50'}">
			<div class="border-b p-3 {wholesale ? 'border-amber-300 bg-amber-50' : 'bg-white'}">
				{#if wholesale}
					<div class="mb-2 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-bold text-white">
						VENTA MAYORISTA — precios de lista mayorista · <button class="underline" onclick={() => setWholesale(false)}>Volver a minorista (F9)</button>
					</div>
				{/if}
				{#if consultarPrecio}
					<div class="mb-2 rounded-md bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-medium text-amber-700">
						Modo consultar precio — los productos no se agregan al carrito · <button class="underline" onclick={toggleConsultarPrecio}>Salir (F3)</button>
					</div>
				{/if}
				<div class="relative">
					<SearchIcon class="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
					<input bind:this={searchInputEl} type="text"
						placeholder={consultarPrecio ? 'Escaneá o buscá para consultar precio...' : 'Escaneá código de barras o buscá producto / promo...'}
						value={cart.query}
						oninput={(e) => {
							cart.query = e.currentTarget.value;
							barcodeError = '';
							enterPending = false;
							if (consultarPrecio) {
								const q = cart.query.trim();
								if (/^\d{16,28}$/.test(q)) cart.query = q.slice(-13);
							}
							cart.debounceSearch(isBarcodeQuery(parseSearch(cart.query.trim()).term) ? 50 : 200);
						}}
						onkeydown={handleSearchKeydown}
						class="w-full rounded-lg border bg-gray-50 py-3 pl-10 pr-4 text-sm focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-200 focus:outline-none {consultarPrecio ? 'border-amber-300' : ''}" />
					{#if barcodeError}<p role="alert" class="mt-1 font-semibold text-red-700">{barcodeError}</p>{/if}
				</div>
				<p class="mt-1.5 text-[11px] text-gray-400">
					Enter=agregar · F2=cobrar · F3=consultar precio · F4=temporal · F5=tickets · F6=retiro · F7=resúmenes · F8=limpiar · F9=mayorista · F1=atajos
				</p>
				<div class="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
					{#each VARIABLE_SKUS as sku}
						<button disabled={consultarPrecio} onclick={() => { portionAmount = ''; portion = sku; }}
							class="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-blue-700 hover:bg-blue-100 disabled:opacity-40">+ {portions[sku]}</button>
					{/each}
					<button onclick={() => { accountsInitialClient = ''; accounts = { sessionId: session.id, cajaNumber: data.cajaNumber || 1 }; }}
						class="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-white hover:bg-blue-800">
						<BookUserIcon class="size-4" /> Deudores
					</button>
					<button onclick={() => collection = { sessionId: session.id, cajaNumber: data.cajaNumber || 1 }}
						class="rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-700 hover:bg-gray-50">Cobrar deuda</button>
				</div>
			</div>

			<div class="flex-1 overflow-y-auto p-3">
				{#if cart.isSearching && matchingOffers.length === 0}
					<p class="mt-8 text-center text-sm text-gray-400">Buscando...</p>
				{:else if matchingOffers.length > 0 || cart.results.length > 0}
					<div class="space-y-3">
						{#if matchingOffers.length > 0}
							<div>
								<div class="mb-1.5 flex items-center justify-between px-1">
									<span class="text-[11px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1">
										<TagIcon class="h-3.5 w-3.5" /> Promociones ({matchingOffers.length})
									</span>
									<span class="text-[10px] text-gray-400">Click para agregar combo</span>
								</div>
								<div class="space-y-1">
									{#each matchingOffers as offer, oi (offer.id)}
										{@const isSelected = enterTarget?.type === 'offer' && enterTarget.item.id === offer.id}
										{@const stock = offerAvailableStock(offer)}
										<button
											onclick={() => addOfferToCart(offer)}
											class="flex w-full items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-left shadow-sm hover:border-emerald-400 hover:bg-emerald-50/80 hover:shadow transition-all {isSelected ? 'ring-2 ring-emerald-500' : ''} {consultarPrecio ? 'cursor-default' : ''}"
										>
											<div class="flex h-10 w-10 items-center justify-center rounded-md bg-emerald-100 text-emerald-700 flex-shrink-0">
												<TagIcon class="h-5 w-5" />
											</div>
											<div class="min-w-0 flex-1">
												<div class="flex items-center gap-1.5 flex-wrap">
													<span class="inline-flex items-center rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
														PROMO
													</span>
													{#if offer.discountType === 'PAY_X_GET_Y'}
														<span class="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
															{offer.items?.[0]?.quantity ?? 3}x{offer.payQuantity ?? 2}
														</span>
													{:else if offer.discountType === 'PERCENTAGE'}
														<span class="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800">
															{offer.discountPercent}% OFF
														</span>
													{/if}
													<p class="truncate text-sm font-semibold text-gray-900">{offer.name}</p>
												</div>
												<p class="truncate text-xs text-gray-500 mt-0.5">
													{offer.items?.map((it) => `${it.product?.name ?? 'Producto'} x${it.quantity}`).join(' + ')}
												</p>
											</div>
											<div class="ml-3 text-right flex-shrink-0">
												<p class="text-sm font-bold text-emerald-700">{formatMoney(effectiveOfferPrice(offer))}</p>
												{#if stock !== null}
													<p class="text-[11px] {stock > 0 ? 'text-emerald-600 font-medium' : 'text-red-500'}">
														{stock > 0 ? `${stock} disp.` : 'Sin stock'}
													</p>
												{:else}
													<p class="text-[11px] text-gray-400">Promo</p>
												{/if}
											</div>
										</button>
									{/each}
								</div>
							</div>
						{/if}

						{#if cart.results.length > 0}
							<div>
								{#if matchingOffers.length > 0}
									<div class="mb-1.5 px-1">
										<span class="text-[11px] font-bold uppercase tracking-wider text-gray-500">
											Productos ({cart.results.length})
										</span>
									</div>
								{/if}
								<div class="space-y-1">
									{#each cart.results as product, pi (product.id)}
										{@const isSelected = enterTarget?.type === 'product' && enterTarget.item.id === product.id}
										<button
											onclick={() => addToCart(product)}
											class="flex w-full items-center gap-3 rounded-lg bg-white p-3 text-left shadow-sm hover:bg-blue-50 hover:shadow transition-all {isSelected ? 'ring-2 ring-blue-200' : ''} {consultarPrecio ? 'cursor-default' : ''}"
										>
											{#if product.imageUrl}
												<img src={product.imageUrl} alt={product.name} class="h-10 w-10 rounded-md object-cover flex-shrink-0" />
											{:else}
												<div class="flex h-10 w-10 items-center justify-center rounded-md bg-gray-100 flex-shrink-0">
													<ImageIcon class="h-5 w-5 text-gray-300" />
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
												{#if isVariableSku(product.sku)}
													<span class="text-sm font-semibold text-blue-700">Importe variable</span>
												{:else}
													<p class="text-sm font-bold {wholesale ? 'text-amber-800' : 'text-gray-900'}">{formatMoney(linePrice(product))}</p>
													{#if missingWholesale(product)}<p class="text-[11px] font-semibold text-red-600">sin precio mayorista</p>{/if}
													<p class="text-[11px] {product.isLowStock ? 'text-red-500 font-medium' : product.stock > 0 ? 'text-green-600' : 'text-red-500'}">
														{product.stock > 0 ? `${product.stock} en stock` : 'Sin stock'}
														{#if product.isLowStock && product.stock > 0} (bajo){/if}
													</p>
												{/if}
											</div>
										</button>
									{/each}
								</div>
							</div>
						{/if}
						{#if cart.isSearching}
							<p class="py-2 text-center text-xs text-gray-400">Buscando más productos...</p>
						{/if}
					</div>
				{:else if cart.query.length >= 2}
					<p class="mt-8 text-center text-sm text-gray-400">No se encontraron productos ni promociones</p>
				{:else}
					<div class="flex h-full flex-col items-center justify-center text-gray-300">
						<QrCodeIcon class="mb-3 h-16 w-16" strokeWidth={1.5} />
						<p class="text-sm">Escaneá un producto o escribí para buscar</p>
					</div>
				{/if}
			</div>
		</div>

		<!-- Panel derecho: carrito -->
		<div class="flex w-[60%] flex-col {wholesale ? 'bg-amber-50' : 'bg-white'}">
			<div class="flex items-center justify-between border-b px-4 py-3">
				<h3 class="text-sm font-bold text-gray-900">
					Ticket {#if cart.items.length > 0}<span class="ml-1 text-xs font-normal text-gray-500">({cart.items.length} {cart.items.length === 1 ? 'producto' : 'productos'} · {cartItemCount} u.)</span>{/if}
				</h3>
				<div class="flex items-center gap-2">
					<div class="flex rounded-lg bg-gray-100 p-0.5 text-xs font-semibold" role="group" aria-label="Tipo de venta (F9)">
						<button onclick={() => setWholesale(false)} aria-pressed={!wholesale} title="Minorista (F9)"
							class="rounded-md px-2.5 py-1 transition-colors {!wholesale ? 'bg-white text-gray-900 shadow' : 'text-gray-500 hover:text-gray-700'}">Minorista</button>
						<button onclick={() => setWholesale(true)} aria-pressed={wholesale} title="Mayorista (F9)"
							class="rounded-md px-2.5 py-1 transition-colors {wholesale ? 'bg-amber-500 text-white shadow' : 'text-gray-500 hover:text-gray-700'}">Mayorista</button>
					</div>
					<button onclick={() => { showMontoModal = true; }} class="text-xs text-blue-600 hover:text-blue-800" title="Producto temporal (F4 o 2 + Enter)">+ Temporal</button>
					{#if cart.items.length > 0}
						<button onclick={clearCart} class="text-xs text-red-500 hover:text-red-700">Limpiar (F8)</button>
					{/if}
				</div>
			</div>

			<div class="flex-1 overflow-y-auto">
				{#if cart.items.length === 0}
					<div class="flex h-full items-center justify-center"><p class="text-sm text-gray-300">Agregá productos al ticket</p></div>
				{:else}
					<!-- One row per line, like the old POS: the whole ticket fits without scrolling. -->
					<table class="w-full text-sm">
						<thead class="sticky top-0 z-10 bg-gray-100 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
							<tr>
								<th class="px-3 py-1.5 text-left">Producto</th>
								<th class="w-28 px-2 py-1.5 text-center">Cant.</th>
								<th class="w-24 px-2 py-1.5 text-right">P. unit.</th>
								<th class="w-28 px-2 py-1.5 text-right">Total</th>
								<th class="w-8"><span class="sr-only">Quitar</span></th>
							</tr>
						</thead>
						<tbody class="divide-y">
							{#each cart.items as item, i (i)}
								<tr data-line-id={item.product?.id} class={item.product && item.product.id === lastAddedId ? 'bg-green-100 ring-2 ring-inset ring-green-500' : 'hover:bg-gray-50'}>
									<td class="max-w-0 px-3 py-1">
										<div class="flex items-center gap-1.5">
											<span class="truncate font-medium text-gray-900" title={item.description}>{item.description}</span>
											{#if item.product && item.product.stock > 0 && item.quantity > item.product.stock}
												<span class="shrink-0 rounded bg-amber-100 px-1 text-xs font-semibold text-amber-900">Stock: {item.product.stock}</span>
											{/if}
											{#if !item.product}<span class="shrink-0 text-xs text-amber-700">{item.variableSku === 'ENVASE' ? '' : item.variableSku ? 'Porción' : '(temporal)'}</span>{/if}
											{#if item.product}
												<button
													type="button"
													class="shrink-0 rounded border px-1 text-[11px] leading-4 disabled:border-transparent"
													aria-label={`Precio mayorista para ${item.description}`}
													aria-pressed={item.wholesale ?? false}
													disabled={Number(item.wholesale ? item.product.price : item.product.wholesalePrice) <= 0}
													onmousedown={(e) => e.preventDefault()}
													onclick={() => { setLineWholesale(item, !item.wholesale); focusSearch(); }}
												>{item.wholesale ? 'Mayorista' : 'Local'}</button>
											{/if}
											{#if missingWholesale(item.product)}<span class="shrink-0 text-xs font-semibold text-red-600" title="Sin precio mayorista: va a precio minorista">sin mayorista<span class="sr-only">: va a precio minorista</span></span>{/if}
										</div>
										{#if item.product}
											<div class="flex gap-2 text-xs">
												<button class="shrink-0 text-blue-700 hover:underline" onclick={() => editPrice(i)}>Modificar precio</button>
												<button
													type="button"
													class="shrink-0 rounded border px-1 font-semibold leading-4 disabled:opacity-40 {item.tenPercent ? 'border-amber-600 bg-amber-100 text-amber-900' : 'text-blue-700 hover:bg-blue-50'}"
													aria-label={`Subir 10% ${item.description}`}
													aria-pressed={!!item.tenPercent}
													disabled={!!item.unitSurcharge && !item.tenPercent}
													title="Sube 10% el precio de lista de este producto. Tocá de nuevo para quitarlo."
													onmousedown={(e) => e.preventDefault()}
													onclick={() => { setLinePrice(item, item.unitPrice, !item.tenPercent); focusSearch(); }}
												>+10%</button>
												{#if item.unitSurcharge}
													<span class="truncate text-amber-800" title={item.surchargeReason}>+{formatMoney(item.unitSurcharge)}/u · {item.surchargeReason}</span>
												{/if}
											</div>
										{/if}
									</td>
									<td class="px-2 py-1"><div class="flex justify-center">
										{#if item.variableSku}1{:else}<QtyStepper quantity={item.quantity} onchange={(qty) => { cart.setQuantity(i, qty); focusSearch(); }} />{/if}
									</div></td>
									<td class="px-2 py-1 text-right tabular-nums text-gray-600" title="Precio promedio con ofertas y aumentos">{formatMoney(priced.rows[i].unit + (item.unitSurcharge ?? 0))}</td>
									<td class="px-2 py-1 text-right font-bold tabular-nums text-gray-900">{formatMoney(priced.rows[i].total)}</td>
									<td class="py-1 pr-2">
										<button onmousedown={(e) => e.preventDefault()} onclick={() => { cart.remove(i); focusSearch(); }} class="flex h-6 w-6 items-center justify-center rounded text-gray-300 hover:bg-red-50 hover:text-red-500" title="Quitar">
											<XIcon class="h-4 w-4" />
										</button>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>

			{#if missingWholesaleCount > 0}
				<div role="alert" class="border-t border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
					{missingWholesaleCount === 1
						? '1 producto no tiene precio mayorista: se cobra a precio minorista.'
						: `${missingWholesaleCount} productos no tienen precio mayorista: se cobran a precio minorista.`}
				</div>
			{/if}

			{#if appliedOffers.length > 0}
				<div class="border-t border-emerald-200 bg-emerald-50/90 px-4 py-2.5 space-y-1">
					{#each appliedOffers as applied}
						<div class="flex items-center justify-between gap-2">
							<span class="text-xs text-emerald-900">
								Oferta aplicada: <strong>{applied.name}</strong>
								{#if applied.times > 1}<span class="text-[11px] text-emerald-700 ml-1 font-medium">x{applied.times}</span>{/if}
							</span>
							<span class="text-xs font-bold text-emerald-800">-{formatMoney(applied.discount)}</span>
						</div>
					{/each}
				</div>
			{/if}

			<div class="border-t">
				{#if offerDiscount > 0}
					<div class="flex items-center justify-between px-5 pt-2 text-xs text-gray-500">
						<span>Subtotal sin ofertas</span>
						<span class="tabular-nums line-through">{formatMoney(cart.total)}</span>
					</div>
					<div class="flex items-center justify-between px-5 pb-1 text-xs font-semibold text-emerald-700">
						<span>Descuento por ofertas</span>
						<span class="tabular-nums">-{formatMoney(offerDiscount)}</span>
					</div>
				{/if}
				{#if priced.increase > 0}
					<div class="flex justify-between px-5 py-2 text-xs font-semibold text-amber-800">
						<span>Aumentos de precio</span><span>+{formatMoney(priced.increase)}</span>
					</div>
				{/if}
				<div class="flex items-center justify-between px-5 py-4 text-white {wholesale ? 'bg-amber-700' : 'bg-gray-900'}">
					<span class="text-lg font-bold">{wholesale ? 'TOTAL MAYORISTA' : 'TOTAL'}</span>
					<span class="text-3xl font-black tabular-nums">{formatMoney(cartTotal)}</span>
				</div>
				<div class="flex gap-2 p-3">
					<button onclick={startPayment} disabled={cart.items.length === 0}
						class="flex-1 rounded-lg bg-green-600 py-3.5 text-base font-bold text-white hover:bg-green-700 active:bg-green-800 disabled:cursor-not-allowed disabled:opacity-40 transition-colors">
						Cobrar (F2)
					</button>
					<button onclick={toggleConsultarPrecio}
						class="rounded-lg border px-3 py-3.5 text-sm font-medium transition-colors {consultarPrecio ? 'bg-amber-100 border-amber-300 text-amber-800' : 'border-gray-300 text-gray-600 hover:bg-gray-50'}"
						title="Consultar precio (F3)" aria-label="Consultar precio">
						<TagIcon class="h-5 w-5" />
					</button>
					<button onclick={() => { showMovementModal = true; }}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50 active:bg-gray-100 transition-colors"
						title="Retiro / pago (F6)" aria-label="Retiro o pago desde caja">
						<CircleMinusIcon class="h-5 w-5" />
					</button>
					<button onclick={openTickets}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50 active:bg-gray-100 transition-colors"
						title="Ver tickets de la caja (F5)" aria-label="Ver tickets de la caja">
						<ReceiptIcon class="h-5 w-5" />
					</button>
					<button onclick={openReports}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50 active:bg-gray-100 transition-colors"
						title="Resúmenes del día (F7)" aria-label="Resúmenes del día">
						<FileTextIcon class="h-5 w-5" />
					</button>
					<button onclick={() => { showCloseModal = true; }}
						class="rounded-lg border border-gray-300 px-4 py-3.5 text-sm font-medium text-gray-600 hover:bg-gray-50 active:bg-gray-100 transition-colors"
						title="Cerrar caja" aria-label="Cerrar caja">
						<LockIcon class="h-5 w-5" />
					</button>
				</div>
			</div>
		</div>
	</div>

	<!-- ===================== MODAL COBRAR ===================== -->
	<ConfirmDialog open={confirmClear} title="¿Limpiar carrito?"
		description="Se quitarán todos los productos del ticket." confirmLabel="Limpiar"
		onconfirm={clearCart} oncancel={() => { confirmClear = false; focusSearch(); }} />

	{#if accounts}
		<Dialog.Root bind:open={() => true, (open) => { if (!open && !accountSaving) accounts = null; }}>
			<Dialog.Content class="block max-h-[92vh] overflow-y-auto p-5 sm:max-w-3xl" onCloseAutoFocus={refocusSearch} showCloseButton={!accountSaving}>
				<Dialog.Title class="text-xl font-bold">Deudores</Dialog.Title>
				<Dialog.Description class="mb-4 text-sm text-muted-foreground">
					Caja {accounts.cajaNumber} · La venta en curso se conserva.
				</Dialog.Description>
				<Accounts register={accounts} initialSelected={accountsInitialClient} onviewticket={openDebtorTicket} bind:saving={accountSaving} bind:requestKey={accountKey} bind:collectionKey />
			</Dialog.Content>
		</Dialog.Root>
	{/if}

	{#if collection}
		<DebtCollection {...collection} bind:requestKey={collectionKey} onclose={() => collection = null} />
	{/if}

	{#if portion}
		<Dialog.Root open onOpenChange={(open) => { if (!open) portion = null; }}>
			<Dialog.Content class="block p-6" onCloseAutoFocus={refocusSearch}>
				<Dialog.Title class="mb-4 text-lg font-bold">{portions[portion]}{portion === 'ENVASE' ? '' : ' por porción'}</Dialog.Title>
				<form onsubmit={(e) => { e.preventDefault(); addPortion(); }}>
					<label for="portion" class="mb-1 block text-xs font-medium text-gray-600">{portion === 'ENVASE' ? 'Importe del envase' : 'Importe de esta porción'}</label>
					<MoneyInput id="portion" min="0.01" required bind:value={portionAmount} />
					<button type="submit" disabled={!isValidCashAmount(Number(portionAmount), true)}
						class="mt-4 w-full rounded-lg bg-blue-700 py-3 font-semibold text-white disabled:opacity-40">Agregar al ticket</button>
				</form>
			</Dialog.Content>
		</Dialog.Root>
	{/if}

	{#if editing !== null}
		{@const item = cart.items[editing]}
		<Dialog.Root open onOpenChange={(open) => { if (!open) editing = null; }}>
			<Dialog.Content class="block p-6" onCloseAutoFocus={refocusSearch}>
				<Dialog.Title class="mb-1 text-lg font-bold">Modificar precio</Dialog.Title>
				<Dialog.Description class="mb-4 text-sm text-gray-600">{item.description} · {item.quantity} u.</Dialog.Description>
				<form class="space-y-3" onsubmit={(e) => { e.preventDefault(); savePrice(); }}>
					<div class="rounded-lg bg-gray-50 p-3 text-xs">
						<p>Lista {formatMoney(item.unitPrice)} · Base por unidad {formatMoney(priceBase)}</p>
						<p class="mt-1 text-gray-600">La base es el promedio con las ofertas actuales. El aumento se suma a cada unidad después de las ofertas, incluso si cambia el medio de pago.</p>
					</div>
					<div>
						<label for="new-price" class="mb-1 block text-xs font-medium">Nuevo precio por unidad</label>
						<MoneyInput id="new-price" min={roundCent(priceBase + 0.01)} required bind:value={newPrice} />
					</div>
					<label class="block text-xs font-medium">Motivo del aumento
						<input required maxlength="200" bind:value={reason} class="mt-1 w-full rounded-lg border px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
					</label>
					<div aria-live="polite" class="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
						{#if increase}
							+{formatMoney(increase)}/u · Total del producto <strong>{formatMoney(priced.rows[editing].base + item.quantity * increase)}</strong>
						{:else}
							El precio debe superar {formatMoney(priceBase)}.
						{/if}
					</div>
					<div class="flex gap-2">
						{#if item.unitSurcharge}
							<button type="button" onclick={() => savePrice(true)} class="flex-1 rounded-lg bg-gray-100 py-3 font-medium">Restablecer precio</button>
						{/if}
						<button type="submit" disabled={!increase || !reason.trim()} class="flex-1 rounded-lg bg-blue-700 py-3 font-semibold text-white disabled:opacity-40">Aplicar</button>
					</div>
				</form>
			</Dialog.Content>
		</Dialog.Root>
	{/if}

	<Dialog.Root bind:open={() => showPayModal, (open) => { if (!isSaving) showPayModal = open; }}>
		<Dialog.Content class="block max-h-[94vh] overflow-y-auto p-5 sm:max-w-lg" onOpenAutoFocus={focusCashInput} onCloseAutoFocus={refocusSearch} showCloseButton={!isSaving}>
			<Dialog.Title class="mb-4 text-lg font-bold">Cobrar{#if wholesale}<span class="ml-2 rounded bg-amber-100 px-2 py-0.5 text-sm text-amber-800">Mayorista</span>{/if}</Dialog.Title>
			<!-- novalidate: el vuelto/mixto deja decimales flotantes que el step=0.01 nativo rechazaría;
			     la validación es canConfirmSale. Enter en cualquier campo confirma (submit implícito). -->
			<form novalidate onsubmit={(e) => { e.preventDefault(); confirmSale(); }}>
				<fieldset disabled={isSaving}>
				<div class="mb-4 rounded-lg bg-gray-900 px-4 py-3 text-center">
					<p class="text-xs text-gray-400">{credit > 0 ? 'Total de la venta' : 'Total a cobrar'}</p>
					<p class="text-3xl font-black text-white tabular-nums">{formatMoney(totalToCharge)}</p>
					{#if priced.increase > 0}
						<p class="text-xs text-amber-300">Incluye aumentos de precio por {formatMoney(priced.increase)}</p>
					{/if}
					{#if cardSurcharge > 0}
						<p class="text-[11px] text-amber-400">incluye recargo tarjeta {formatMoney(cardSurcharge)} ({activeSurchargePercent}%)</p>
					{/if}
				</div>
				<div class="mb-4 flex gap-1 rounded-lg bg-gray-100 p-1 [&_small]:block">
					<button type="button" onclick={() => { payMode = 'CASH'; cashReceived = ''; }} class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {payMode === 'CASH' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}" data-payment-key="e">Efectivo <small class="opacity-60">Alt+E</small></button>
					<button type="button" onclick={() => { payMode = 'CARD'; }} class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {payMode === 'CARD' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}" data-payment-key="t">Tarjeta <small class="opacity-60">Alt+T</small></button>
					<button type="button" onclick={() => { payMode = 'QR'; }} class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {payMode === 'QR' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}" data-payment-key="q">QR <small class="opacity-60">Alt+Q</small></button>
					<button type="button" onclick={() => { payMode = 'SPLIT'; splitFirst = ''; splitSecond = ''; }} class="flex-1 rounded-md py-2 text-sm font-medium transition-colors {payMode === 'SPLIT' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}" data-payment-key="m">Mixto <small class="opacity-60">Alt+M</small></button>
					<button type="button" onclick={() => payMode = 'ACCOUNT'} class="flex-1 rounded-md py-2 text-sm font-medium {payMode === 'ACCOUNT' ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}">Cuenta</button>
				</div>

				{#if hasExcludedCashOffers}
					<div class="mb-3 rounded-lg bg-amber-50 p-2.5 text-center text-xs text-amber-800 border border-amber-200">
						Ofertas no aplicables con este medio de pago (solo efectivo).
					</div>
				{/if}

				{#if payMode === 'CASH'}
					<div class="space-y-3">
						<div>
							<label for="pay-cash-input" class="mb-1 block text-xs font-medium text-gray-500">Cliente paga con</label>
							<div class="flex items-center gap-2">
								<MoneyInput id="pay-cash-input" bind:value={cashReceived} bind:ref={cashInput} min="0"
									onkeydown={(e) => {
										if (e.key === 'Enter' && payMode === 'CASH' && !String(cashReceived ?? "").trim()) {
											e.preventDefault();
											cashReceived = String(totalToCharge);
											void confirmSale();
										}
									}}
									class="py-3 text-lg font-bold focus:ring-2 focus:ring-blue-200" />
								<button type="button" class="rounded bg-blue-50 p-3 font-semibold text-blue-700"
									onclick={() => (cashReceived = String(totalToCharge))}>Exacto</button>
							</div>
						</div>
						{#if cash.kind === 'change'}
							<div class="rounded-lg bg-green-50 p-4 text-center" aria-live="polite">
								<p class="text-sm font-medium text-green-700">Vuelto a entregar</p>
								<p class="text-5xl font-black text-green-700 tabular-nums">{formatMoney(cash.amount)}</p>
							</div>
						{:else if cash.kind === 'exact'}
							<p class="rounded-lg bg-green-50 p-3 text-center text-base font-bold text-green-700" aria-live="polite">Sin vuelto - Pago exacto</p>
						{:else if cash.kind === 'short'}
							<p class="rounded-lg bg-red-50 p-3 text-center text-base font-bold text-red-700" aria-live="polite">Falta {formatMoney(cash.amount)} para completar el pago</p>
						{:else}
							<p class="text-center text-sm text-gray-500">Ingrese el monto con el que paga el cliente</p>
						{/if}
					</div>
				{:else if payMode === 'CARD'}
					<div class="rounded-lg bg-blue-50 p-4 text-center">
						<p class="text-sm text-blue-700">Se cobrará <span class="font-bold">{formatMoney(totalToCharge)}</span> con tarjeta.</p>
						{#if cardSurcharge > 0}
							<p class="text-xs text-blue-500 mt-1">Base {formatMoney(cartTotal)} + recargo {activeSurchargePercent}% ({formatMoney(cardSurcharge)})</p>
						{/if}
					</div>
				{:else if payMode === 'QR'}
					<div class="rounded-lg bg-violet-50 p-4 text-center">
						<p class="text-sm text-violet-700">Se cobrará <span class="font-bold">{formatMoney(cartTotal)}</span> por QR.</p>
						<p class="mt-1 text-xs text-violet-500">Confirmá que el pago figure aprobado en la app antes de continuar.</p>
					</div>
				{:else if payMode === 'ACCOUNT'}
					<p class="text-sm text-gray-600">Toda la venta queda en cuenta corriente. Para un pago parcial, elegí Mixto.</p>
				{:else}
					<div class="space-y-3">
						<div class="grid grid-cols-3 gap-1 rounded-lg bg-gray-100 p-1">
							{#each SPLIT_PAIRS as pair (pair.id)}
								<button
									type="button"
									onclick={() => selectSplitPair(pair.id)}
									class="flex-1 rounded-md py-1.5 text-xs font-medium transition-colors {splitPairId ===
									pair.id
										? 'bg-white shadow text-gray-900'
										: 'text-gray-500 hover:text-gray-700'}"
								>
									{pair.label}
								</button>
							{/each}
						</div>
						<div class="grid grid-cols-2 gap-3">
							{#each (['first', 'second'] as const) as side}
								<div>
									<label for="split-{side}" class="mb-1 block text-xs font-medium text-gray-500">
										{PAYMENT_LABELS[splitPair[side]]}
									</label>
									<MoneyInput id="split-{side}" min="0" value={side === 'first' ? splitFirst : splitSecond}
										oninput={(e) => updateSplit(side, e.currentTarget.value)} />
								</div>
							{/each}
						</div>
						{#if splitPair.second === 'QR' || splitPair.first === 'QR'}
							<p class="text-center text-xs text-violet-600">
								Confirmá que el pago QR figure aprobado en la app antes de continuar.
							</p>
						{/if}
						{#if Math.abs(roundCent(splitRemaining)) >= 0.01}
							<p class="text-center text-xs text-red-500">
								{splitRemaining > 0 ? `Faltan ${formatMoney(splitRemaining)}` : `Sobran ${formatMoney(Math.abs(splitRemaining))}`}
							</p>
						{/if}
						{#if cardSurcharge > 0}
							<p class="text-center text-xs text-blue-600">Recargo tarjeta {activeSurchargePercent}%: {formatMoney(cardSurcharge)} → total {formatMoney(totalToCharge)}</p>
						{/if}
					</div>
				{/if}

				{#if credit > 0 || (payMode === 'SPLIT' && splitPair.second === 'ACCOUNT')}
					<div class="mt-3 space-y-2">
						<DebtClientPicker bind:client />
						{#if credit > 0 && credit <= cartTotal}
							<p class="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-900">
								Cobro ahora {formatMoney(totalToCharge - credit)} · Queda en cuenta {formatMoney(credit)}
							</p>
						{/if}
					</div>
				{/if}

				{#if needsSurchargeDecision}
					<div
						class="mt-4 rounded-lg border p-3 transition-colors {applyCardSurcharge
							? 'border-blue-300 bg-blue-50/60'
							: 'border-gray-200'}"
					>
						<div class="flex items-center gap-2">
							<label class="flex cursor-pointer items-center gap-2">
								<input
									type="checkbox"
									bind:checked={applyCardSurcharge}
									class="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
								/>
								<span class="text-sm font-medium text-gray-700">Recargo tarjeta</span>
							</label>

							<div class="ml-auto flex items-center gap-1">
								{#each SURCHARGE_PRESETS as pct (pct)}
									{@const isSelected =
										applyCardSurcharge && surchargeParsed.valid && activeSurchargePercent === pct}
									<button
										type="button"
										onclick={() => selectSurchargePreset(pct)}
										class="rounded-md border px-2 py-1 text-xs font-semibold transition-colors {isSelected
											? 'border-blue-600 bg-blue-600 text-white'
											: 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'}"
									>
										{pct}%
									</button>
								{/each}
								<div class="relative flex items-center">
									<input
										type="number"
										min="0"
										max="100"
										step="any"
										aria-label="Porcentaje de recargo tarjeta"
										value={surchargePercentInput}
										oninput={(e) => {
											surchargePercentInput = e.currentTarget.value;
											applyCardSurcharge = e.currentTarget.value.trim() !== '';
										}}
										class="w-16 rounded-md border border-gray-300 bg-white py-1 pl-2 pr-5 text-right text-xs font-semibold tabular-nums focus:border-blue-500 focus:outline-none"
									/>
									<span class="pointer-events-none absolute right-1.5 text-[11px] text-gray-400">
										%
									</span>
								</div>
							</div>
						</div>

						{#if applyCardSurcharge && !surchargeParsed.valid}
							<p class="mt-1.5 text-xs text-red-600">
								Ingresá un porcentaje entre 0 y 100.
							</p>
						{:else if applyCardSurcharge && cardSurcharge > 0}
							<p class="mt-1.5 text-right text-xs font-semibold tabular-nums text-blue-700">
								+{formatMoney(cardSurcharge)} sobre {formatMoney(cardBaseAmount)} con tarjeta
							</p>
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

				<button type="submit" disabled={!canConfirmSale || isSaving}
					class="mt-4 w-full rounded-lg bg-green-600 py-3.5 text-base font-bold text-white hover:bg-green-700 active:bg-green-800 disabled:cursor-not-allowed disabled:opacity-40 transition-colors">
					{isSaving ? 'Registrando...' : 'Confirmar Venta (Enter)'}
				</button>
				</fieldset>
			</form>
		</Dialog.Content>
	</Dialog.Root>

	<!-- ===================== MODAL RESUMENES ===================== -->
	<Dialog.Root bind:open={showReportsModal}>
		<Dialog.Content class="block p-6" onCloseAutoFocus={refocusSearch}>
			<Dialog.Title class="mb-4 text-lg font-bold">Resúmenes</Dialog.Title>

			<div class="mb-4">
				<label for="report-date" class="mb-1 block text-xs font-medium text-gray-500">Día</label>
				<input id="report-date" type="date" bind:value={reportDate}
					class="w-full rounded-lg border px-3 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 focus:outline-none" />
			</div>

			<div class="space-y-2">
				<button type="button" onclick={() => { showReportsModal = false; openTickets(); }}
					class="flex w-full items-center justify-between rounded-lg border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-800 hover:bg-gray-50 transition-colors">
					<span>Tickets de esta caja</span>
					<span class="text-[11px] font-normal text-gray-400">ver e imprimir</span>
				</button>
				<a href="/caja/resumen?{reportQuery}"
					class="flex w-full items-center justify-between rounded-lg bg-gray-900 px-4 py-3 text-sm font-semibold text-white hover:bg-gray-800 transition-colors">
					<span>Resumen del día</span>
					<span class="text-[11px] font-normal text-gray-400">ticket · esta caja</span>
				</a>
				<!-- Descarga directa: el endpoint responde con Content-Disposition. -->
				<a href="/caja/api/pos/day-report?{reportQuery}" download
					class="flex w-full items-center justify-between rounded-lg border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-800 hover:bg-gray-50 transition-colors">
					<span>Resumen detallado</span>
					<span class="text-[11px] font-normal text-gray-400">comprobantes · CSV</span>
				</a>
			</div>
		</Dialog.Content>
	</Dialog.Root>

	
	<!-- ===================== MODAL TICKETS ===================== -->
	<Dialog.Root bind:open={showTicketsModal}>
		<Dialog.Content class="block p-6 sm:max-w-xl" onCloseAutoFocus={refocusSearch}>
			<div class="mb-4 flex items-center justify-between">
				<Dialog.Title class="text-lg font-bold">Tickets de esta caja</Dialog.Title>
				<button type="button" onclick={openTickets} class="text-xs text-blue-600 hover:underline" disabled={isLoadingTickets}>
					Actualizar
				</button>
			</div>
			<Dialog.Description class="mb-4 text-xs text-gray-500">
				Comprobantes emitidos durante la sesión abierta de caja. Podés verlos o reimprimirlos.
			</Dialog.Description>

			{#if isLoadingTickets}
				<div class="py-12 text-center text-sm text-gray-400">Cargando tickets...</div>
			{:else if sessionTickets.length === 0}
				<div class="py-12 text-center text-sm text-gray-400">
					No hay tickets emitidos en esta sesión todavía.
				</div>
			{:else}
				<div class="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
					{#each sessionTickets as ticket (ticket.id)}
						<div class="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-3 hover:bg-gray-50 transition-colors">
							<div class="min-w-0 flex-1">
								<div class="flex items-center gap-2">
									<span class="font-bold text-gray-900">Ticket #{ticket.orderNumber}</span>
									<span class="text-xs text-gray-400">{formatDateTime(ticket.createdAt)}</span>
									{#if ticket.invoice?.status === 'ISSUED'}
										<span class="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
											Factura C {docNumber(ticket.invoice)}
										</span>
									{/if}
								</div>
								<p class="truncate text-xs text-gray-500 mt-0.5">
									{ticket.items.length} {ticket.items.length === 1 ? 'ítem' : 'ítems'} ·
									{ticket.items.map((i) => `${i.quantity}x ${i.description || i.product?.name}`).slice(0, 3).join(', ')}{ticket.items.length > 3 ? '...' : ''}
								</p>
								<div class="mt-1 flex items-center gap-2 text-[11px] text-gray-500">
									{#each ticket.payments as pay (pay.id)}
										<span class="rounded bg-gray-100 px-1.5 py-0.5">{PAYMENT_LABELS[pay.method] ?? pay.method}</span>
									{/each}
								</div>
							</div>
							<div class="ml-4 flex items-center gap-3">
								<span class="text-base font-bold text-gray-900 tabular-nums">{formatMoney(ticket.total)}</span>
								<div class="flex gap-1.5">
									<button
										type="button"
										onclick={() => viewTicket(ticket)}
										class="rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 transition-colors"
									>
										Ver
									</button>
									<button
										type="button"
										onclick={() => printTicketDirectly(ticket)}
										class="flex items-center gap-1 rounded-md bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
									>
										<PrinterIcon class="h-3.5 w-3.5" />
										Imprimir
									</button>
								</div>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</Dialog.Content>
	</Dialog.Root>

	<!-- ===================== MODAL MONTO SUELTO ===================== -->
	<Dialog.Root bind:open={showMontoModal}>
		<Dialog.Content class="block p-6" onCloseAutoFocus={refocusSearch}>
			<Dialog.Title class="mb-4 text-lg font-bold">Producto temporal</Dialog.Title>
			<Dialog.Description class="mb-3 text-xs text-gray-500">Agregá al ticket un producto que no está cargado en el catálogo.</Dialog.Description>
			<form novalidate onsubmit={(e) => { e.preventDefault(); addMontoSuelto(); }}>
				<div class="space-y-3">
					<div>
						<label for="monto-desc" class="mb-1 block text-xs font-medium text-gray-500">Nombre del producto</label>
						<input id="monto-desc" type="text" bind:value={montoDescription} placeholder="Ej: Servicio de hielo"
							class="w-full rounded-lg border px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
					</div>
					<div class="flex gap-3">
						<div class="w-24">
							<label for="monto-qty" class="mb-1 block text-xs font-medium text-gray-500">Cantidad</label>
							<input id="monto-qty" type="number" min="1" step="1" bind:value={montoQty}
								class="w-full rounded-lg border px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none" />
						</div>
						<div class="flex-1">
							<label for="monto-amount" class="mb-1 block text-xs font-medium text-gray-500">Precio unitario ($)</label>
							<MoneyInput id="monto-amount" min="0.01" bind:value={montoAmount} />
						</div>
					</div>
				</div>
				<div class="mt-4 flex gap-2">
					<button type="button" onclick={() => { showMontoModal = false; }} class="flex-1 rounded-lg bg-gray-100 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-200 transition-colors">Cancelar</button>
					<button type="submit" class="flex-1 rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors">Agregar</button>
				</div>
			</form>
		</Dialog.Content>
	</Dialog.Root>

	{#if showCloseModal}
		<CajaCloseModal channel="LOCAL" cajaNumber={data.cajaNumber || 1} initialSessionId={session?.id} onclose={() => { showCloseModal = false; }} onclosed={onSessionClosed} />
	{/if}
	{#if showMovementModal}
		<CajaMovementModal
			channel="LOCAL"
			cajaNumber={data.cajaNumber || 1}
			cashierName={data.user?.username ?? null}
			onvoucher={openMovementVoucher}
			onclose={() => { showMovementModal = false; }}
		/>
	{/if}

	<!-- ===================== SHORTCUTS ===================== -->
	<Dialog.Root bind:open={showShortcuts}>
		<Dialog.Content class="block p-6" onCloseAutoFocus={refocusSearch}>
			<Dialog.Title class="mb-4 text-lg font-bold">Atajos de teclado</Dialog.Title>
			<div class="space-y-2 text-sm">
				{#each SHORTCUTS as [action, key] (key)}
					<div class="flex justify-between"><span class="text-gray-600">{action}</span><kbd class="rounded bg-gray-100 px-2 py-0.5 text-xs font-mono">{key}</kbd></div>
				{/each}
			</div>
			<button onclick={() => { showShortcuts = false; }} class="mt-4 w-full rounded-lg bg-gray-100 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-200 transition-colors">Cerrar (Esc)</button>
		</Dialog.Content>
	</Dialog.Root>
{/if}

<style>
	@media print {
		:global(body) { background: white !important; }
		:global(header), .print\:hidden { display: none !important; }
	}
</style>
