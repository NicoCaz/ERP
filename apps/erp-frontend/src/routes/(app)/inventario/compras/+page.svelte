<script lang="ts">
	import { invalidateAll } from "$app/navigation";
	import * as Table from "$lib/components/ui/table/index.js";
	import SortHeader from "$lib/components/sort-header.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import CameraIcon from "@lucide/svelte/icons/camera";
	import FileImageIcon from "@lucide/svelte/icons/file-image";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import ReceiptScanModal from "$lib/components/inventory/receipt-scan-modal.svelte";
	import { formatDateTime, formatMoney } from "$lib/format-price";

	let { data } = $props();

	let scanModalOpen = $state(false);
	// The list only carries receiptId; the photo is fetched when the viewer opens.
	let viewingReceipt = $state<{ id: string; image?: string; reference?: string; error?: string } | null>(null);
	async function openReceipt(id: string, reference: string) {
		viewingReceipt = { id, reference };
		let next: { image?: string; error?: string };
		try {
			const res = await fetch(`/api/inventory/receipts/${id}`);
			if (!res.ok) throw new Error();
			next = { image: ((await res.json()) as { imageBase64: string }).imageBase64 };
		} catch {
			next = { error: 'No se pudo cargar el comprobante.' };
		}
		// Ignore a late answer for a receipt the user already closed or replaced.
		if (viewingReceipt?.id === id) viewingReceipt = { id, reference, ...next };
	}
</script>

<PageHeader
	title="Compras"
	description="Historial de ingresos de mercadería y recálculo de costo promedio (WAC)."
	back="/inventario"
>
	<div class="flex items-center gap-2">
		<Button
			variant="default"
			class="bg-blue-600 hover:bg-blue-700 text-white gap-2 shadow-sm font-semibold"
			onclick={() => (scanModalOpen = true)}
		>
			<CameraIcon class="h-4 w-4" />
			Escanear Factura / Recibo
		</Button>

		<Button variant="outline" href="/inventario/compras/nuevo">
			<PlusIcon class="mr-2 h-4 w-4" />
			Carga Manual
		</Button>
	</div>
</PageHeader>

<form method="GET" class="flex items-end gap-4 mb-4">
	<div class="space-y-1">
		<label for="from-date" class="text-sm font-medium">Desde</label>
		<Input id="from-date" name="from" type="date" value={data.from} />
	</div>
	<div class="space-y-1">
		<label for="to-date" class="text-sm font-medium">Hasta</label>
		<Input id="to-date" name="to" type="date" value={data.to} />
	</div>
	{#if data.limit !== 50}<input type="hidden" name="limit" value={data.limit} />{/if}
	<Button type="submit">Aplicar</Button>
</form>

<SearchForm placeholder="Buscar producto, SKU o referencia..." total={data.total} noun="compra" preserveParams={["from", "to", "limit"]} />

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head><SortHeader label="Fecha/Hora" defaultDesc /></Table.Head>
				<Table.Head><SortHeader label="Producto" column="name" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Cantidad" column="quantity" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Costo Unitario" column="unitCost" /></Table.Head>
				<Table.Head class="text-right"><SortHeader label="Subtotal" column="subtotal" /></Table.Head>
				<Table.Head><SortHeader label="Usuario" column="username" /></Table.Head>
				<Table.Head><SortHeader label="Referencia" column="reference" /></Table.Head>
				<Table.Head class="text-center w-[80px]">Comprobante</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.purchases as purchase}
				<Table.Row>
					<Table.Cell class="text-sm">{formatDateTime(purchase.createdAt)}</Table.Cell>
					<Table.Cell>
						<div class="font-medium">{purchase.productName}</div>
						<div class="text-xs text-muted-foreground font-mono">
							{purchase.productSku}{purchase.barcode ? ` / ${purchase.barcode}` : ''}
						</div>
					</Table.Cell>
					<Table.Cell class="text-right font-bold">{purchase.quantity}</Table.Cell>
					<Table.Cell class="text-right">{formatMoney(purchase.unitCost)}</Table.Cell>
					<Table.Cell class="text-right font-medium">{formatMoney(purchase.subtotal)}</Table.Cell>
					<Table.Cell class="text-sm">{purchase.username}</Table.Cell>
					<Table.Cell class="text-sm text-muted-foreground">{purchase.reference || '-'}</Table.Cell>
					<Table.Cell class="text-center">
						{#if purchase.receiptId}
							<Button
								variant="ghost"
								size="sm"
								class="h-8 px-2 text-xs gap-1 text-primary hover:text-primary"
								onclick={() => openReceipt(purchase.receiptId!, purchase.reference)}
							>
								<FileImageIcon class="h-3.5 w-3.5" />
								<span>Foto</span>
							</Button>
						{:else}
							<span class="text-muted-foreground text-xs">-</span>
						{/if}
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={8} class="h-24 text-center">
						No se encontraron compras en el período seleccionado.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

<Pagination total={data.total} limit={data.limit} />

<!-- Modal de Escaneo con IA & WAC -->
<ReceiptScanModal
	bind:open={scanModalOpen}
	products={data.products}
	categories={data.categories}
	onSuccess={() => invalidateAll()}
/>

<!-- Modal para ver comprobante guardado -->
<Dialog.Root open={viewingReceipt !== null} onOpenChange={(o) => { if (!o) viewingReceipt = null; }}>
	<Dialog.Content class="sm:max-w-2xl max-h-[85vh] flex flex-col p-4">
		<Dialog.Header class="pb-2 border-b">
			<Dialog.Title class="text-base flex items-center gap-2">
				<FileImageIcon class="h-4 w-4 text-primary" />
				<span>Comprobante Adjunto</span>
			</Dialog.Title>
			{#if viewingReceipt?.reference}
				<Dialog.Description class="text-xs">
					Referencia: <strong>{viewingReceipt.reference}</strong>
				</Dialog.Description>
			{/if}
		</Dialog.Header>
		<div class="flex-1 overflow-auto flex items-center justify-center p-2 bg-muted/20 rounded mt-2">
			{#if viewingReceipt?.image}
				<img
					src={viewingReceipt.image}
					alt="Foto del comprobante"
					class="max-w-full max-h-[550px] object-contain rounded shadow"
				/>
			{:else if viewingReceipt?.error}
				<p class="text-sm text-destructive">{viewingReceipt.error}</p>
			{:else}
				<p class="text-sm text-muted-foreground">Cargando comprobante…</p>
			{/if}
		</div>
		<Dialog.Footer class="pt-2">
			<Button variant="outline" size="sm" onclick={() => (viewingReceipt = null)}>
				Cerrar
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
