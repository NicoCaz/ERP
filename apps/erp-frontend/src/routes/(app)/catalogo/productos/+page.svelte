<script lang="ts">
	import SortHeader from "$lib/components/sort-header.svelte";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import Share2Icon from "@lucide/svelte/icons/share-2";
	import CopyIcon from "@lucide/svelte/icons/copy";
	import CheckIcon from "@lucide/svelte/icons/check";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import ActiveBadge from "$lib/components/active-badge.svelte";
	import { formatMoney, formatPriceUpdated } from "$lib/format-price";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { goto, invalidateAll, preloadData, pushState } from "$app/navigation";
	import { page } from "$app/state";
	import ProductPage from "./[id]/+page.svelte";

	// La busqueda y el paginado son server-side: el catalogo entero no entra en una pagina.
	let { data } = $props();

	let shareModalOpen = $state(false);
	let linkCopied = $state(false);

	const publicUrl = $derived.by(() => {
		if (typeof window === "undefined") return `/mayorista?key=${data.wholesaleKey}`;
		return `${window.location.origin}/mayorista?key=${data.wholesaleKey}`;
	});

	async function copyPublicLink() {
		if (typeof window !== "undefined") {
			try {
				await navigator.clipboard.writeText(publicUrl);
			} catch {
				linkCopied = false;
				window.alert("No se pudo copiar el enlace. Seleccioná la dirección y copiala manualmente.");
				return;
			}
			linkCopied = true;
			setTimeout(() => (linkCopied = false), 2000);
		}
	}

	const whatsappShareUrl = $derived.by(() => {
		const msg = encodeURIComponent(`¡Hola! Te comparto nuestra lista de precios mayorista actualizada:\n${publicUrl}`);
		return `https://wa.me/?text=${msg}`;
	});

	async function nativeShare() {
		if (typeof navigator !== "undefined" && navigator.share) {
			try {
				await navigator.share({
					title: "Lista de Precios Mayorista",
					text: "Consultá nuestra lista de precios mayorista:",
					url: publicUrl
				});
				return;
			} catch {
				// Cancelled by user
			}
		}
		copyPublicLink();
	}

	type PriceRow = {
		price: string | number;
		updatedAt?: Date | string | null;
		priceTier?: { isDefault?: boolean } | null;
	};

	function findPrice(product: { prices?: PriceRow[] }, wholesale: boolean): PriceRow | undefined {
		return product.prices?.find((p) => (wholesale ? !p.priceTier?.isDefault : Boolean(p.priceTier?.isDefault)));
	}

	// Editar en un modal sin salir de la lista (shallow routing: la URL pasa a la del
	// producto y "atrás" lo cierra). Ctrl/Cmd+click sigue abriendo la página suelta.
	// El error de validación de un producto anterior no se muestra (ni se re-guarda) en otro.
	let staleForm = $state.raw<unknown>(null);

	async function openProduct(e: MouseEvent, href: string) {
		if (e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		const result = await preloadData(href);
		// A failed preload (new deploy, network) still comes back as "loaded", with this list's own data.
		if (result.type !== "loaded" || result.status !== 200 || !result.data.product) return goto(href);
		staleForm = page.form;
		pushState(href, { product: result.data as App.PageState["product"] });
	}

	async function closeAfterSave() {
		await invalidateAll();
		history.back();
	}
</script>

<PageHeader title="Productos" description="Administrá el catálogo de productos disponibles para la venta." class="mb-4">
	<div class="flex items-center gap-2">
		<Button variant="outline" onclick={() => (shareModalOpen = true)}>
			<Share2Icon class="mr-2 h-4 w-4" />
			Compartir Mayorista
		</Button>
		<Button href="/catalogo/productos/nuevo">
			<PlusIcon class="mr-2 h-4 w-4" />
			Nuevo Producto
		</Button>
	</div>
</PageHeader>

<SearchForm placeholder="Buscar por SKU o Nombre..." total={data.total} noun="producto" />

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head><SortHeader label="SKU" column="sku" /></Table.Head>
				<Table.Head><SortHeader label="Nombre" /></Table.Head>
				<Table.Head><SortHeader label="Categoría" column="category" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Precio Minorista" column="retail" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Precio Mayorista" column="wholesale" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Stock Actual" column="stock" /></Table.Head>
				<Table.Head><SortHeader label="Estado" column="active" /></Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.products as product (product.id)}
				{@const retail = findPrice(product, false)}
				{@const wholesale = findPrice(product, true)}
				<Table.Row>
					<Table.Cell class="font-medium font-mono text-sm">{product.sku || '—'}</Table.Cell>
					<Table.Cell>{product.name}</Table.Cell>
					<Table.Cell>
						{#if product.category}
							<Badge variant="outline">{product.category.name}</Badge>
						{:else}
							<span class="text-muted-foreground">-</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right tabular-nums">
						{#if retail}
							<div class="font-medium">{formatMoney(retail.price)}</div>
							<div class="text-xs text-muted-foreground" title="Última modificación del precio minorista">
								act. {formatPriceUpdated(retail.updatedAt)}
							</div>
						{:else}
							<span class="text-muted-foreground">-</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right tabular-nums">
						{#if wholesale}
							<div class="font-medium">{formatMoney(wholesale.price)}</div>
							<div class="text-xs text-muted-foreground" title="Última modificación del precio mayorista">
								act. {formatPriceUpdated(wholesale.updatedAt)}
							</div>
						{:else}
							<span class="text-muted-foreground">-</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="text-right font-semibold">
						{product.inventory?.quantity ?? 0}
						<span class="text-xs font-normal text-muted-foreground ml-1">{product.unitLabel}</span>
					</Table.Cell>
					<Table.Cell>
						<ActiveBadge active={product.isActive} />
					</Table.Cell>
					<Table.Cell class="text-right">
						<Button variant="ghost" size="sm" href="/catalogo/productos/{product.id}"
							onclick={(e) => openProduct(e, `/catalogo/productos/${product.id}`)}>
							Ver / Editar
						</Button>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={8} class="h-24 text-center">
						No se encontraron productos.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

<Pagination total={data.total} limit={data.limit} />

{#if page.state.product}
	<Dialog.Root open onOpenChange={(open) => { if (!open) history.back(); }}>
		<Dialog.Content class="max-h-[90vh] overflow-y-auto p-6 pt-10 sm:max-w-3xl">
			<Dialog.Title class="sr-only">Editar producto</Dialog.Title>
			<ProductPage
				data={page.state.product}
				form={page.form === staleForm ? null : page.form}
				ondone={closeAfterSave}
			/>
		</Dialog.Content>
	</Dialog.Root>
{/if}

<Dialog.Root bind:open={shareModalOpen}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Compartir Lista de Precios Mayorista</Dialog.Title>
			<Dialog.Description>
				Tus clientes pueden ver los precios y pedir por WhatsApp directamente desde el celular sin necesidad de usuario ni contraseña.
			</Dialog.Description>
		</Dialog.Header>

		<div class="space-y-4 py-3">
			<div class="flex items-center gap-2">
				<input
					readonly
					value={publicUrl}
					class="flex-1 rounded-md border border-input bg-muted px-3 py-2 text-xs font-mono text-muted-foreground select-all"
				/>
				<Button size="sm" variant="secondary" onclick={copyPublicLink}>
					{#if linkCopied}
						<CheckIcon class="mr-1 h-3.5 w-3.5 text-emerald-600" />
						Copiado
					{:else}
						<CopyIcon class="mr-1 h-3.5 w-3.5" />
						Copiar
					{/if}
				</Button>
			</div>

			<div class="grid grid-cols-2 gap-2">
				<Button variant="outline" href={whatsappShareUrl} target="_blank" rel="noopener noreferrer" class="w-full">
					💬 Enviar por WhatsApp
				</Button>
				<Button variant="outline" href="/mayorista" target="_blank" class="w-full">
					🌐 Ver Catálogo
				</Button>
			</div>

			<Button class="w-full bg-amber-500 hover:bg-amber-600 text-white font-semibold" onclick={nativeShare}>
				<Share2Icon class="mr-2 h-4 w-4" />
				Compartir en 1 click
			</Button>
		</div>
	</Dialog.Content>
</Dialog.Root>
