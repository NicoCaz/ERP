<script lang="ts">
	import * as Form from "$lib/components/ui/form/index.js";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { offerSchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import TrashIcon from "@lucide/svelte/icons/trash-2";

	import type { z } from "zod";

	let { data, form: pageForm } = $props();

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof offerSchema>>(data.form as any, {
		// @ts-expect-error Zod version mismatch
		validators: zodClient(offerSchema)
	});

	const { form: formData, enhance } = form;

	let items = $state<{ product: any; quantity: number }[]>([]);
	let selectedProductId = $state("");
	let selectedQuantity = $state(1);

	$effect(() => {
		$formData.itemsJson = JSON.stringify(
			items.map((i) => ({ productId: i.product.id, quantity: i.quantity }))
		);
	});

	function addItem() {
		if (!selectedProductId || selectedQuantity <= 0) return;
		const prod = data.products.find((p: any) => p.id === selectedProductId);
		if (!prod) return;

		const existing = items.find((i) => i.product.id === prod.id);
		if (existing) {
			existing.quantity += selectedQuantity;
		} else {
			items.push({ product: prod, quantity: selectedQuantity });
		}

		selectedProductId = "";
		selectedQuantity = 1;
	}

	function removeItem(productId: string) {
		items = items.filter((i) => i.product.id !== productId);
	}
</script>

<div class="flex items-center space-x-4 mb-6">
	<Button variant="outline" size="icon" href="/catalogo/ofertas">
		<ChevronLeftIcon class="h-4 w-4" />
	</Button>
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Nueva Oferta</h2>
		<p class="text-muted-foreground">Cantidad especial (ej. 3x$1000) o combo de productos a precio fijo.</p>
	</div>
</div>

<div class="max-w-3xl">
	<form method="POST" use:enhance class="space-y-6">
		{#if (pageForm as any)?.error}
			<div class="p-4 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
				{(pageForm as any).error}
			</div>
		{/if}

		<input type="hidden" name="itemsJson" bind:value={$formData.itemsJson} />

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<div class="grid grid-cols-3 gap-4">
				<Form.Field {form} name="name">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Nombre *</Form.Label>
							<Input {...props} bind:value={$formData.name} placeholder="Ej. 3 Cervezas x $1000" />
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="type">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Tipo *</Form.Label>
							<select
								class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
								{...props}
								bind:value={$formData.type}
							>
								<option value="QTY_BREAK">Cantidad (ej. 3x$1000)</option>
								<option value="COMBO">Combo (varios productos)</option>
							</select>
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>

				<Form.Field {form} name="totalPrice">
					<Form.Control>
						{#snippet children({ props })}
							<Form.Label>Precio Total ($) *</Form.Label>
							<Input type="number" step="0.01" {...props} bind:value={$formData.totalPrice} placeholder="Ej. 3000" />
						{/snippet}
					</Form.Control>
					<Form.FieldErrors />
				</Form.Field>
			</div>
		</div>

		<div class="border rounded-md p-6 space-y-4 bg-card">
			<h3 class="text-lg font-semibold">Productos de la oferta</h3>
			<p class="text-sm text-muted-foreground">
				Para "cantidad" (ej. llevando 3 iguales), agregá un solo producto con la cantidad requerida.
				Para "combo", agregá cada producto distinto con su cantidad.
			</p>
			<div class="flex items-end gap-2">
				<div class="flex-1 space-y-1">
					<label for="offer-product" class="text-sm font-medium">Producto</label>
					<select
						id="offer-product"
						class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm"
						bind:value={selectedProductId}
					>
						<option value="" disabled selected>Buscar...</option>
						{#each data.products as product}
							<option value={product.id}>[{product.sku}] {product.name}</option>
						{/each}
					</select>
				</div>
				<div class="w-24 space-y-1">
					<label for="offer-qty" class="text-sm font-medium">Cant.</label>
					<Input id="offer-qty" type="number" bind:value={selectedQuantity} min="1" />
				</div>
				<Button type="button" onclick={addItem} disabled={!selectedProductId}>
					<PlusIcon class="h-4 w-4 mr-2" /> Agregar
				</Button>
			</div>

			<div class="rounded-md border">
				<Table.Root>
					<Table.Body>
						{#each items as item}
							<Table.Row>
								<Table.Cell class="py-2 font-medium">{item.product.name}</Table.Cell>
								<Table.Cell class="py-2 text-right">x{item.quantity}</Table.Cell>
								<Table.Cell class="w-10 py-2">
									<Button
										type="button"
										variant="ghost"
										size="icon"
										class="h-8 w-8 text-destructive"
										onclick={() => removeItem(item.product.id)}
									>
										<TrashIcon class="h-4 w-4" />
									</Button>
								</Table.Cell>
							</Table.Row>
						{:else}
							<Table.Row>
								<Table.Cell colspan={3} class="h-16 text-center text-muted-foreground">
									Sin productos agregados
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
			<Form.Field {form} name="itemsJson">
				<Form.FieldErrors />
			</Form.Field>
		</div>

		<div class="flex justify-end gap-4">
			<Button variant="outline" href="/catalogo/ofertas">Cancelar</Button>
			<Form.Button disabled={items.length === 0}>Crear Oferta</Form.Button>
		</div>
	</form>
</div>
