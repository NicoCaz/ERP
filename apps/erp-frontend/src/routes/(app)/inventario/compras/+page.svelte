<script lang="ts">
	import { goto } from "$app/navigation";
	import SearchForm from "$lib/components/search-form.svelte";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import CheckIcon from "@lucide/svelte/icons/check";
	import FileImageIcon from "@lucide/svelte/icons/file-image";
	import Pagination from "$lib/components/pagination.svelte";
	import PageHeader from "$lib/components/page-header.svelte";
	import { formatDateTime, formatMoney } from "$lib/format-price";
	import { emptyLine, startPurchase } from "$lib/purchase";

	let { data } = $props();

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

	function repeat(purchase: (typeof data.purchases)[number]) {
		const items = purchase.items.map((i) => ({ ...emptyLine(), productId: i.productId, quantity: i.quantity, price: i.unitCost }));
		if (startPurchase(items, purchase.reference ?? "")) goto("/inventario/compras/nuevo");
	}
</script>

<PageHeader title="Compras" description="La mercadería que entró. Tocá una compra para ver el detalle." back="/inventario">
	<Button class="h-11" href="/inventario/compras/nuevo">
		<PlusIcon class="mr-2 size-4" />
		Cargar compra
	</Button>
</PageHeader>

{#if data.saved}
	<p class="mb-4 flex items-center gap-2 rounded-md bg-green-50 p-3 text-sm font-medium text-green-800" role="status">
		<CheckIcon class="size-4" /> Compra guardada. El stock y los costos ya están actualizados.
	</p>
{/if}

<form method="GET" class="flex flex-wrap items-end gap-4 mb-4">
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

<SearchForm placeholder="Buscar proveedor o producto..." total={data.total} noun="compra" preserveParams={["from", "to", "limit"]} />

<p class="mb-3 text-sm">Total comprado: <strong class="tabular-nums">{formatMoney(data.amount)}</strong></p>

<ul class="divide-y rounded-lg border bg-card">
	{#each data.purchases as purchase, i (purchase.id)}
		<li>
			<details open={data.saved && i === 0}>
				<summary class="flex cursor-pointer flex-wrap items-center justify-between gap-x-4 gap-y-1 p-4 hover:bg-muted/40">
					<span class="min-w-0">
						<span class="block font-medium">{purchase.reference || "Sin proveedor"}</span>
						<span class="block text-xs text-muted-foreground">
							{formatDateTime(purchase.createdAt)} · {purchase.items.length} {purchase.items.length === 1 ? "producto" : "productos"}{purchase.username ? ` · ${purchase.username}` : ""}
						</span>
					</span>
					<strong class="tabular-nums">{formatMoney(purchase.total)}</strong>
				</summary>
				<div class="space-y-3 border-t bg-muted/20 p-4">
					<ul class="space-y-2 text-sm">
						{#each purchase.items as item}
							<li class="flex items-baseline justify-between gap-3">
								<span class="min-w-0">
									{item.name}
									<span class="block text-xs text-muted-foreground">{item.quantity} × {formatMoney(item.unitCost)}</span>
								</span>
								<span class="tabular-nums">{formatMoney(item.quantity * item.unitCost)}</span>
							</li>
						{/each}
					</ul>
					<div class="flex flex-wrap gap-2">
						<Button variant="outline" size="sm" onclick={() => repeat(purchase)}>Repetir compra</Button>
						{#if purchase.receiptId}
							<Button variant="outline" size="sm" onclick={() => openReceipt(purchase.receiptId!, purchase.reference ?? "")}>
								<FileImageIcon class="mr-1 size-4" /> Ver factura
							</Button>
						{/if}
					</div>
				</div>
			</details>
		</li>
	{:else}
		<li class="p-8 text-center text-muted-foreground">No hay compras en estas fechas.</li>
	{/each}
</ul>

<Pagination total={data.total} limit={data.limit} />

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
