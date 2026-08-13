<script lang="ts">
	import type { PageData } from './$types';
	import type { PosProduct } from '$lib/services/pos.service';
	import { posService } from '$lib/services/pos.service';

	let { data }: { data: PageData } = $props();

	type CartItem = {
		product: PosProduct;
		quantity: number;
	};

	const token = data.token ?? undefined;
	const opts = { token };

	let session = $state(data.session);
	let openingCashInput = $state('');
	let closingCashInput = $state('');

	let searchQuery = $state('');
	let searchResults = $state<PosProduct[]>([]);
	let cart = $state<CartItem[]>([]);
	let showPayment = $state(false);
	let paymentMethod = $state<'CASH' | 'CARD'>('CASH');
	let cashGiven = $state('');
	let saleSuccess = $state(false);
	let saleError = $state('');
	let isSearching = $state(false);
	let searchTimeout: ReturnType<typeof setTimeout> | null = null;

	const cartTotal = $derived(
		cart.reduce((sum, item) => sum + Number(item.product.price ?? 0) * item.quantity, 0)
	);

	const changeAmount = $derived(
		paymentMethod === 'CASH' && cashGiven ? Number(cashGiven) - cartTotal : 0
	);

	async function openSession() {
		const amount = parseFloat(openingCashInput);
		if (isNaN(amount) || amount < 0) return;

		try {
			session = await posService.openCashSession({ openingCash: amount, channel: 'LOCAL' }, opts);
		} catch (err) {
			console.error('Error al abrir sesión:', err);
		}
	}

	async function closeSession() {
		const amount = parseFloat(closingCashInput);
		if (isNaN(amount) || amount < 0) return;

		try {
			await posService.closeCashSession({ closingCash: amount }, opts);
			session = null;
			closingCashInput = '';
		} catch (err) {
			console.error('Error al cerrar sesión:', err);
		}
	}

	async function doSearch(query: string) {
		if (query.length < 2) {
			searchResults = [];
			return;
		}
		isSearching = true;
		try {
			searchResults = await posService.searchProducts(query, opts);
		} catch {
			searchResults = [];
		} finally {
			isSearching = false;
		}
	}

	function onSearchInput() {
		if (searchTimeout) clearTimeout(searchTimeout);
		searchTimeout = setTimeout(() => doSearch(searchQuery), 250);
	}

	function addToCart(product: PosProduct) {
		const existing = cart.find((item) => item.product.id === product.id);
		if (existing) {
			existing.quantity += 1;
			cart = [...cart];
		} else {
			cart = [...cart, { product, quantity: 1 }];
		}
		searchQuery = '';
		searchResults = [];
	}

	function removeFromCart(index: number) {
		cart = cart.filter((_, i) => i !== index);
	}

	function updateQuantity(index: number, qty: number) {
		if (qty <= 0) {
			removeFromCart(index);
			return;
		}
		cart[index].quantity = qty;
		cart = [...cart];
	}

	function startPayment() {
		if (cart.length === 0) return;
		showPayment = true;
		saleError = '';
		cashGiven = String(cartTotal);
	}

	async function confirmSale() {
		saleError = '';
		const items = cart.map((item) => ({
			productId: item.product.id,
			quantity: item.quantity
		}));
		const payments = [{ method: paymentMethod, amount: cartTotal }];

		try {
			await posService.createSale({ items, payments }, opts);
			saleSuccess = true;
			cart = [];
			showPayment = false;
			setTimeout(() => {
				saleSuccess = false;
			}, 2000);
		} catch (err) {
			saleError = err instanceof Error ? err.message : 'Error al registrar la venta';
		}
	}

	function handleSearchKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			if (searchResults.length === 1) {
				addToCart(searchResults[0]);
			} else if (searchQuery === '' && cart.length > 0) {
				startPayment();
			}
		}
	}
</script>

{#if !session}
	<!-- Apertura de caja -->
	<div class="flex flex-1 items-center justify-center">
		<div class="w-full max-w-sm space-y-4 rounded-xl border bg-white p-8 shadow-sm">
			<h2 class="text-lg font-bold text-gray-900">Abrir Caja</h2>
			<p class="text-sm text-gray-500">Ingresá el efectivo inicial para comenzar tu turno.</p>
			<div>
				<label for="opening" class="mb-1 block text-sm font-medium text-gray-700">
					Efectivo inicial ($)
				</label>
				<input
					id="opening"
					type="number"
					step="0.01"
					min="0"
					bind:value={openingCashInput}
					class="w-full rounded-lg border px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
					onkeydown={(e) => e.key === 'Enter' && openSession()}
				/>
			</div>
			<button
				onclick={openSession}
				class="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800"
			>
				Abrir Sesión
			</button>
		</div>
	</div>
{:else}
	<!-- POS principal -->
	<div class="flex flex-1">
		<!-- Panel izquierdo: búsqueda y resultados -->
		<div class="flex w-1/2 flex-col border-r">
			<div class="border-b p-3">
				<input
					type="text"
					placeholder="Escaneá código de barras o buscá por nombre..."
					bind:value={searchQuery}
					oninput={onSearchInput}
					onkeydown={handleSearchKeydown}
					class="w-full rounded-lg border px-3 py-2.5 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
					autofocus
				/>
			</div>

			<div class="flex-1 overflow-y-auto p-3">
				{#if isSearching}
					<p class="text-center text-sm text-gray-400">Buscando...</p>
				{:else if searchResults.length > 0}
					<div class="space-y-1">
						{#each searchResults as product (product.id)}
							<button
								onclick={() => addToCart(product)}
								class="flex w-full items-center justify-between rounded-lg p-3 text-left hover:bg-gray-50"
							>
								<div>
									<p class="text-sm font-medium text-gray-900">{product.name}</p>
									<p class="text-xs text-gray-500">
										{product.sku}
										{#if product.barcode}· {product.barcode}{/if}
										· Stock: {product.stock}
									</p>
								</div>
								<span class="text-sm font-bold text-gray-900">
									${Number(product.price ?? 0).toFixed(2)}
								</span>
							</button>
						{/each}
					</div>
				{:else if searchQuery.length >= 2}
					<p class="text-center text-sm text-gray-400">Sin resultados</p>
				{:else}
					<div class="flex h-full items-center justify-center">
						<p class="text-sm text-gray-400">
							Escaneá un producto o escribí para buscar
						</p>
					</div>
				{/if}
			</div>
		</div>

		<!-- Panel derecho: carrito -->
		<div class="flex w-1/2 flex-col">
			<div class="border-b p-3">
				<h3 class="text-sm font-bold text-gray-900">Ticket</h3>
			</div>

			<div class="flex-1 overflow-y-auto p-3">
				{#if cart.length === 0}
					<p class="mt-8 text-center text-sm text-gray-400">
						Agregá productos al ticket
					</p>
				{:else}
					<div class="space-y-2">
						{#each cart as item, i (item.product.id)}
							<div class="flex items-center justify-between rounded-lg bg-gray-50 p-3">
								<div class="flex-1">
									<p class="text-sm font-medium">{item.product.name}</p>
									<p class="text-xs text-gray-500">
										${Number(item.product.price ?? 0).toFixed(2)} × {item.quantity}
									</p>
								</div>
								<div class="flex items-center gap-2">
									<button
										onclick={() => updateQuantity(i, item.quantity - 1)}
										class="flex h-7 w-7 items-center justify-center rounded bg-gray-200 text-sm font-bold hover:bg-gray-300"
									>
										−
									</button>
									<span class="w-6 text-center text-sm font-medium">{item.quantity}</span>
									<button
										onclick={() => updateQuantity(i, item.quantity + 1)}
										class="flex h-7 w-7 items-center justify-center rounded bg-gray-200 text-sm font-bold hover:bg-gray-300"
									>
										+
									</button>
									<span class="ml-2 w-20 text-right text-sm font-bold">
										${(Number(item.product.price ?? 0) * item.quantity).toFixed(2)}
									</span>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>

			{#if saleSuccess}
				<div class="border-t bg-green-50 p-4 text-center">
					<p class="text-lg font-bold text-green-700">Venta registrada</p>
				</div>
			{/if}

			<div class="border-t bg-white p-4">
				<div class="mb-3 flex items-center justify-between">
					<span class="text-lg font-bold">TOTAL</span>
					<span class="text-2xl font-bold">${cartTotal.toFixed(2)}</span>
				</div>

				{#if showPayment}
					<div class="space-y-3">
						<div class="flex gap-2">
							<button
								onclick={() => (paymentMethod = 'CASH')}
								class="flex-1 rounded-lg px-3 py-2 text-sm font-medium {paymentMethod === 'CASH'
									? 'bg-blue-700 text-white'
									: 'bg-gray-100 text-gray-700'}"
							>
								Efectivo
							</button>
							<button
								onclick={() => (paymentMethod = 'CARD')}
								class="flex-1 rounded-lg px-3 py-2 text-sm font-medium {paymentMethod === 'CARD'
									? 'bg-blue-700 text-white'
									: 'bg-gray-100 text-gray-700'}"
							>
								Tarjeta
							</button>
						</div>

						{#if paymentMethod === 'CASH'}
							<div>
								<label for="cash" class="mb-1 block text-xs text-gray-500">
									Efectivo recibido
								</label>
								<input
									id="cash"
									type="number"
									step="0.01"
									bind:value={cashGiven}
									class="w-full rounded-lg border px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
									onkeydown={(e) => e.key === 'Enter' && confirmSale()}
								/>
								{#if changeAmount > 0}
									<p class="mt-1 text-sm font-bold text-green-700">
										Vuelto: ${changeAmount.toFixed(2)}
									</p>
								{/if}
							</div>
						{/if}

						{#if saleError}
							<p class="text-sm text-red-600">{saleError}</p>
						{/if}

						<div class="flex gap-2">
							<button
								onclick={() => (showPayment = false)}
								class="flex-1 rounded-lg bg-gray-100 px-3 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-200"
							>
								Cancelar
							</button>
							<button
								onclick={confirmSale}
								class="flex-1 rounded-lg bg-green-600 px-3 py-2.5 text-sm font-medium text-white hover:bg-green-700"
							>
								Confirmar Venta
							</button>
						</div>
					</div>
				{:else}
					<div class="flex gap-2">
						<button
							onclick={startPayment}
							disabled={cart.length === 0}
							class="flex-1 rounded-lg bg-green-600 px-4 py-3 text-sm font-bold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
						>
							Cobrar
						</button>
						<button
							onclick={() => {
								closingCashInput = '';
								const dialog = document.getElementById('close-dialog');
								if (dialog instanceof HTMLDialogElement) dialog.showModal();
							}}
							class="rounded-lg bg-gray-100 px-4 py-3 text-sm font-medium text-gray-700 hover:bg-gray-200"
						>
							Cerrar Caja
						</button>
					</div>
				{/if}
			</div>
		</div>
	</div>

	<!-- Dialog para cerrar caja -->
	<dialog id="close-dialog" class="rounded-xl p-0 shadow-xl backdrop:bg-black/50">
		<div class="w-80 p-6">
			<h3 class="mb-4 text-lg font-bold">Cerrar Caja</h3>
			<label for="closing" class="mb-1 block text-sm text-gray-600">
				Efectivo contado ($)
			</label>
			<input
				id="closing"
				type="number"
				step="0.01"
				min="0"
				bind:value={closingCashInput}
				class="mb-4 w-full rounded-lg border px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
			/>
			<div class="flex gap-2">
				<button
					onclick={() => {
						const dialog = document.getElementById('close-dialog');
						if (dialog instanceof HTMLDialogElement) dialog.close();
					}}
					class="flex-1 rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium text-gray-700"
				>
					Cancelar
				</button>
				<button
					onclick={() => {
						closeSession();
						const dialog = document.getElementById('close-dialog');
						if (dialog instanceof HTMLDialogElement) dialog.close();
					}}
					class="flex-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white"
				>
					Cerrar
				</button>
			</div>
		</div>
	</dialog>
{/if}
