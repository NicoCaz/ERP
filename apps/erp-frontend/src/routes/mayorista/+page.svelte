<script lang="ts">
	import { formatMoney } from "$lib/format-price";

	let { data } = $props();

	type WholesaleItem = (typeof data.items)[number];

	// Wholesale terms as sent by the store on 2026-12-29.
	const conditions = [
		"Precios con todos los descuentos aplicados para pago en efectivo. Consultá recargos con cualquier otro medio de pago.",
		"Los pedidos se toman con 48 hs de anticipación.",
		"Precios retirando desde nuestro local. Entregas a domicilio: 5% de recargo, compra mínima $100.000.",
		"Horario de atención mayorista y minorista: lunes a sábados de 9:00 a 23:00, domingos de 10:00 a 22:00."
	];
	const minimums = [
		["Vodka", "2 unidades"],
		["Licores", "2 unidades"],
		["Gin", "2 unidades"],
		["Whisky", "2 unidades"],
		["Ron", "2 unidades"],
		["Aperitivos", "3 unidades"],
		["Fernet", "3 unidades"],
		["Espumantes", "2 unidades"],
		["Energizantes", "12 unidades"],
		["Cervezas en botella descartable", "Patagonia 3 unidades, Corona 6 unidades"],
		["Cervezas en lata 473 cc", "1 pack x 12 unidades"],
		["Latones", "CCU 6 unidades, Quilmes 8 unidades"],
		["Cajones", "12 unidades, 2 marcas mezcladas por cajón"],
		["Vinos", "3 unidades por marca"],
		["Vinos en caja", "6 unidades"],
		["Jugos, gaseosas y aguas", "Pack cerrado"]
	];

	const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
	let search = $state("");
	let selectedCategory = $state("TODAS");
	let copied = $state(false);

	const validItems = $derived(data.items ?? []);
	const validOffers = $derived(data.offers ?? []);

	const filteredOffers = $derived.by(() => {
		const q = fold(search.trim());
		if (!q) return validOffers;
		return validOffers.filter((o) => {
			if (fold(o.name).includes(q)) return true;
			return o.items.some((it) => fold(it.productName).includes(q));
		});
	});

	const categories = $derived.by(() => {
		const set = new Set<string>();
		for (const item of validItems) {
			if (item.category) set.add(item.category);
		}
		const cats = Array.from(set).sort();
		if (validOffers.length > 0) {
			return ["TODAS", "OFERTAS", ...cats];
		}
		return ["TODAS", ...cats];
	});

	const filteredItems = $derived.by(() => {
		const q = fold(search.trim());
		return validItems.filter((item) => {
			const matchesCategory = selectedCategory === "TODAS" || item.category === selectedCategory;
			const matchesQuery = !q || fold(item.name).includes(q) || (item.sku && fold(item.sku).includes(q));
			return matchesCategory && matchesQuery;
		});
	});

	const hasVisibleOffers = $derived((selectedCategory === "TODAS" || selectedCategory === "OFERTAS") && filteredOffers.length > 0);

	const groupedItems = $derived.by(() => {
		const groups: Record<string, WholesaleItem[]> = {};
		for (const item of filteredItems) {
			const cat = item.category || "General";
			if (!groups[cat]) groups[cat] = [];
			groups[cat].push(item);
		}
		return groups;
	});

	async function copyLink() {
		if (typeof window !== "undefined") {
			try {
				await navigator.clipboard.writeText(data.shareUrl);
			} catch {
				copied = false;
				window.alert("No se pudo copiar el enlace. Copialo desde la barra de direcciones.");
				return;
			}
			copied = true;
			setTimeout(() => (copied = false), 2000);
		}
	}

	const cleanWhatsapp = $derived.by(() => {
		const num = (data.settings?.whatsappNumber || data.settings?.phone || "").replace(/\D/g, "");
		if (!num) return "";
		return num.startsWith("54") ? num : `549${num}`;
	});

	const whatsappUrl = $derived.by(() => {
		if (!cleanWhatsapp) return "";
		const msg = encodeURIComponent("¡Hola! Estuve viendo la lista de precios mayorista y quiero consultar para hacer un pedido.");
		return `https://wa.me/${cleanWhatsapp}?text=${msg}`;
	});
</script>

<svelte:head>
	<title>{data.settings?.businessName ?? "Sede de Bebidas"} — Lista de Precios Mayorista</title>
	<meta name="description" content="Lista de precios mayorista actualizada" />
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="min-h-screen bg-slate-50 text-slate-900 print:bg-white print:text-black">
	<!-- Top Banner -->
	<header class="border-b bg-white px-4 py-6 shadow-sm print:border-b-2 print:shadow-none">
		<div class="mx-auto flex max-w-5xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
			<div>
				<div class="flex items-center gap-2">
					<span class="rounded bg-amber-500 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-white">Mayorista</span>
					<h1 class="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">{data.settings?.businessName ?? "Sede de Bebidas"}</h1>
				</div>
				<p class="mt-1 text-sm text-slate-500">
					Lista de precios oficial · Actualizada al {new Date().toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" })}
				</p>
			</div>

			<div class="flex flex-wrap items-center gap-2 print:hidden">
				{#if whatsappUrl}
					<a
						href={whatsappUrl}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow transition hover:bg-emerald-700"
					>
						<span>💬 Pedir por WhatsApp</span>
					</a>
				{/if}
				<button
					type="button"
					onclick={() => window.print()}
					class="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
				>
					<span>🖨️ Imprimir / PDF</span>
				</button>
				<button
					type="button"
					onclick={copyLink}
					class="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50"
				>
					<span>{copied ? "✓ ¡Enlace copiado!" : "🔗 Compartir enlace"}</span>
				</button>
			</div>
		</div>
	</header>

	<main class="mx-auto max-w-5xl px-4 py-6">
		<section class="mb-6 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm print:border-none print:p-0 print:shadow-none">
			<h2 class="font-bold text-slate-900">Condiciones de venta</h2>
			<ul class="mt-2 list-disc space-y-1 pl-5">
				{#each conditions as condition}
					<li>{condition}</li>
				{/each}
			</ul>
			<h2 class="mt-4 font-bold text-slate-900">Compra mínima</h2>
			<dl class="mt-2 grid gap-x-8 sm:grid-cols-2 print:grid-cols-2">
				{#each minimums as [product, minimum]}
					<div class="flex justify-between gap-4 border-b border-slate-100 py-1.5">
						<dt>{product}</dt>
						<dd class="text-right font-semibold text-slate-900">{minimum}</dd>
					</div>
				{/each}
			</dl>
		</section>

		<!-- Filters (hidden on print) -->
		<div class="mb-6 flex flex-col gap-3 print:hidden">
			<div class="relative">
				<input
					type="search"
					bind:value={search}
					placeholder="Buscar producto por nombre o código..."
					class="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm shadow-sm placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
				/>
			</div>

			{#if categories.length > 2}
				<div class="flex flex-nowrap gap-1.5 overflow-x-auto pb-1 text-xs">
					{#each categories as cat}
						<button
							type="button"
							onclick={() => (selectedCategory = cat)}
							aria-pressed={selectedCategory === cat}
							class="min-h-9 shrink-0 rounded-full px-3 py-1 font-medium transition {selectedCategory === cat ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'}"
						>
							{cat}
						</button>
					{/each}
				</div>
			{/if}
		</div>

		<!-- Products list grouped by Category -->
		{#if hasVisibleOffers}
			<section class="mb-8 overflow-hidden rounded-xl border border-amber-200 bg-white shadow-sm print:border-none print:shadow-none">
				<div class="flex items-center justify-between border-b border-amber-200 bg-amber-50/80 px-4 py-3 print:bg-white print:border-b-2 print:px-0">
					<div class="flex items-center gap-2">
						<span class="rounded bg-amber-500 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-white">Promos</span>
						<h2 class="text-base font-bold uppercase tracking-wide text-amber-950">Ofertas y Combos</h2>
					</div>
					<span class="text-xs font-medium text-amber-800">Solo en efectivo</span>
				</div>

				<div class="divide-y divide-amber-100 print:divide-slate-200">
					{#each filteredOffers as offer}
						<div class="flex items-center justify-between px-4 py-3 hover:bg-amber-50/30 print:px-0 print:py-2">
							<div class="min-w-0 pr-4">
								<p class="font-semibold text-slate-900">{offer.name}</p>
								<div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
									{#if offer.discountType === 'PAY_X_GET_Y'}
										<span class="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900">
											Llevá {offer.items?.[0]?.quantity ?? '?'} Pagá {offer.payQuantity}
										</span>
									{:else if offer.discountType === 'PERCENTAGE'}
										<span class="rounded bg-purple-100 px-1.5 py-0.5 font-bold text-purple-900">
											{offer.discountPercent}% OFF
										</span>
									{/if}
									<span>
										({offer.items.map((it) => `${it.quantity}x ${it.productName}`).join(' + ')})
									</span>
								</div>
							</div>

							{#if offer.totalPrice != null}
								<div class="shrink-0 text-right">
									<span class="text-base font-black text-amber-800 sm:text-lg">
										{formatMoney(offer.totalPrice)}
									</span>
								</div>
							{/if}
						</div>
					{/each}
				</div>
			</section>
		{/if}

		{#if Object.keys(groupedItems).length === 0 && !hasVisibleOffers}
			<div class="rounded-xl border border-dashed border-slate-300 p-12 text-center text-slate-500">
				No se encontraron productos que coincidan con la búsqueda.
			</div>
		{:else}
			<div class="space-y-8">
				{#each Object.entries(groupedItems) as [catName, items]}
					<section class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm print:border-none print:shadow-none">
						<div class="border-b bg-slate-50 px-4 py-3 print:bg-white print:border-b-2 print:px-0">
							<h2 class="text-base font-bold text-slate-800 uppercase tracking-wide">{catName}</h2>
						</div>

						<div class="divide-y divide-slate-100 print:divide-slate-200">
							{#each items as item}
								<div class="flex items-center justify-between px-4 py-3 hover:bg-slate-50/50 print:px-0 print:py-2">
									<div class="min-w-0 pr-4">
										<p class="font-semibold text-slate-900">{item.name}</p>
										<div class="flex items-center gap-2 text-xs text-slate-500">
											{#if item.sku}
												<span class="font-mono">{item.sku}</span>
												<span>·</span>
											{/if}
											<span>{item.unitLabel}</span>
										</div>
									</div>

									<div class="shrink-0 text-right">
										<span class="text-base font-black text-slate-900 sm:text-lg">
											{formatMoney(item.price)}
										</span>
									</div>
								</div>
							{/each}
						</div>
					</section>
				{/each}
			</div>
		{/if}

		<!-- Footer -->
		<footer class="mt-12 border-t border-slate-200 pt-6 text-center text-xs text-slate-500">
			<p>{data.settings?.businessName ?? "Sede de Bebidas"} {data.settings?.address ? `· ${data.settings.address}` : ""}</p>
			{#if data.settings?.phone}
				<p class="mt-1">Teléfono / WhatsApp: {data.settings.phone}</p>
			{/if}
			<p class="mt-2 text-slate-400">Precios sujetos a modificación sin previo aviso.</p>
		</footer>
	</main>
</div>
