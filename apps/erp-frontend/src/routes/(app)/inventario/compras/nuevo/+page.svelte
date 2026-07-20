<script lang="ts">
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash";

	let { data, form } = $props();

	// Dynamic purchase items
	let items = $state<Array<{ productId: string; quantity: number; unitCost: number }>>([
		{ productId: '', quantity: 1, unitCost: 0 }
	]);

	function addItem() {
		items = [...items, { productId: '', quantity: 1, unitCost: 0 }];
	}

	function removeItem(index: number) {
		items = items.filter((_, i) => i !== index);
		if (items.length === 0) {
			items = [{ productId: '', quantity: 1, unitCost: 0 }];
		}
	}
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/inventario">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Ingreso de Compra</h2>
		<p class="text-muted-foreground">Registrá la compra de mercadería a proveedores para incrementar stock y actualizar el costo promedio ponderado.</p>
	</div>
</div>

<div class="max-w-4xl">
	<form method="POST" class="space-y-6">
		{#if form?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{form.error}
			</div>
		{/if}

		<!-- Hidden serialized items -->
		<input type="hidden" name="items" value={JSON.stringify(items)} />

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<div class="space-y-2 max-w-md">
				<label for="reference" class="text-sm font-medium leading-none">
					Referencia / Proveedor / Nro. Remito
				</label>
				<Input 
					id="reference" 
					name="reference" 
					placeholder="Ej. Factura Nro 0001-4929 - Proveedor Pepsi" 
				/>
				<p class="text-xs text-muted-foreground">Ingresá datos que identifiquen el origen de esta compra.</p>
			</div>

			<div class="space-y-4 pt-4">
				<div class="flex items-center justify-between">
					<h3 class="text-lg font-semibold">Detalle de Compra</h3>
					<Button type="button" variant="outline" size="sm" onclick={addItem}>
						<PlusIcon class="mr-2 h-4 w-4" />
						Agregar Fila
					</Button>
				</div>

				<div class="rounded-md border bg-background overflow-hidden">
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head class="w-[45%]">Producto *</Table.Head>
								<Table.Head class="w-[20%] text-right">Cantidad *</Table.Head>
								<Table.Head class="w-[25%] text-right">Costo Unitario ($) *</Table.Head>
								<Table.Head class="w-[10%] text-center">Acciones</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each items as item, index}
								<Table.Row>
									<Table.Cell>
										<select 
											class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
											bind:value={item.productId}
											required
										>
											<option value="" disabled selected>Seleccione producto...</option>
											{#each data.products as product}
												<option value={product.id}>[{product.sku}] {product.name}</option>
											{/each}
										</select>
									</Table.Cell>
									<Table.Cell class="text-right">
										<Input 
											type="number" 
											min="1" 
											step="1"
											class="text-right"
											bind:value={item.quantity}
											required
										/>
									</Table.Cell>
									<Table.Cell class="text-right">
										<Input 
											type="number" 
											min="0" 
											step="0.01" 
											class="text-right"
											bind:value={item.unitCost}
											required
										/>
									</Table.Cell>
									<Table.Cell class="text-center">
										<Button 
											type="button" 
											variant="ghost" 
											size="icon" 
											class="text-destructive hover:bg-destructive/10"
											onclick={() => removeItem(index)}
										>
											<TrashIcon class="h-4 w-4" />
										</Button>
									</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				</div>
			</div>
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/inventario">Cancelar</Button>
			<Button type="submit">Guardar Compra</Button>
		</div>
	</form>
</div>
