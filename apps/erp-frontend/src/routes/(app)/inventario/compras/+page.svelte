<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import CameraIcon from "@lucide/svelte/icons/camera";
	import FileImageIcon from "@lucide/svelte/icons/file-image";
	import Pagination from "$lib/components/pagination.svelte";
	import ReceiptScanModal from "$lib/components/inventory/receipt-scan-modal.svelte";

	interface PurchaseRecord {
		id: string;
		createdAt: string;
		productName: string;
		productSku: string;
		barcode?: string;
		quantity: number;
		unitCost: number;
		subtotal: number;
		username: string;
		reference: string;
		receiptImage?: string | null;
	}

	interface PageData {
		purchases: PurchaseRecord[];
		products: any[];
		categories: any[];
		total: number;
		from: string;
		to: string;
		page: number;
		limit: number;
	}

	let { data }: { data: PageData } = $props();

	let fromDate = $state(data.from);
	let toDate = $state(data.to);
	let scanModalOpen = $state(false);
	let viewingReceipt = $state<{ image: string; reference?: string } | null>(null);

	const pageUrl = (page: number) => `/inventario/compras?from=${data.from}&to=${data.to}&page=${page}&limit=${data.limit}`;

	function applyFilter() {
		const params = new URLSearchParams({ from: fromDate, to: toDate });
		window.location.href = `/inventario/compras?${params.toString()}`;
	}

	function formatDate(dateStr: string): string {
		return new Date(dateStr).toLocaleDateString('es-AR', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function formatMoney(value: number): string {
		return '$' + value.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	}
</script>

<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
	<div class="flex items-center space-x-4">
		<Button variant="outline" size="icon" href="/inventario">
			<ChevronLeftIcon class="h-4 w-4" />
		</Button>
		<div>
			<h2 class="text-3xl font-bold tracking-tight">Compras</h2>
			<p class="text-muted-foreground">Historial de ingresos de mercadería y recálculo de costo promedio (WAC).</p>
		</div>
	</div>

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
</div>

<div class="flex items-end gap-4 mb-4">
	<div class="space-y-1">
		<label for="from-date" class="text-sm font-medium">Desde</label>
		<Input id="from-date" type="date" bind:value={fromDate} />
	</div>
	<div class="space-y-1">
		<label for="to-date" class="text-sm font-medium">Hasta</label>
		<Input id="to-date" type="date" bind:value={toDate} />
	</div>
	<Button onclick={applyFilter}>Aplicar</Button>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Fecha/Hora</Table.Head>
				<Table.Head>Producto</Table.Head>
				<Table.Head class="text-right">Cantidad</Table.Head>
				<Table.Head class="text-right">Costo Unitario</Table.Head>
				<Table.Head class="text-right">Subtotal</Table.Head>
				<Table.Head>Usuario</Table.Head>
				<Table.Head>Referencia</Table.Head>
				<Table.Head class="text-center w-[80px]">Comprobante</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.purchases as purchase}
				<Table.Row>
					<Table.Cell class="text-sm">{formatDate(purchase.createdAt)}</Table.Cell>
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
						{#if purchase.receiptImage}
							<Button
								variant="ghost"
								size="sm"
								class="h-8 px-2 text-xs gap-1 text-primary hover:text-primary"
								onclick={() => (viewingReceipt = { image: purchase.receiptImage!, reference: purchase.reference })}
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

<Pagination page={data.page} total={data.total} limit={data.limit} {pageUrl} />

<!-- Modal de Escaneo con IA & WAC -->
<ReceiptScanModal
	bind:open={scanModalOpen}
	products={data.products}
	categories={data.categories}
	onSuccess={() => window.location.reload()}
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
			{/if}
		</div>
		<Dialog.Footer class="pt-2">
			<Button variant="outline" size="sm" onclick={() => (viewingReceipt = null)}>
				Cerrar
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
