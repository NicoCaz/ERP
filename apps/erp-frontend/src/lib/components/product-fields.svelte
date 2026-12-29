<script lang="ts">
	import { Input } from "$lib/components/ui/input/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import FieldError, { invalid, type FieldErrors } from "$lib/components/field-error.svelte";
	import SkuConflictNotice from "$lib/components/sku-conflict-notice.svelte";
	import { formatPriceUpdated } from "$lib/format-price";
	import type { createSkuChecker } from "$lib/sku-lookup.svelte";

	type Num = string | number | null | undefined;
	type Stamp = Date | string | null | undefined;

	// Campos compartidos por el alta y la edición de producto. `updatedAt` presente = modo edición.
	let {
		values,
		errors,
		categories,
		skuCheck,
		price = $bindable(values.price ?? ""),
		costPrice = $bindable(values.costPrice ?? ""),
		updatedAt
	}: {
		values: {
			sku?: string | null;
			name?: string;
			categoryId?: string | null;
			unitLabel?: string;
			price?: Num;
			wholesalePrice?: Num;
			costPrice?: Num;
			minStock?: Num;
			imageUrl?: string | null;
		};
		errors: FieldErrors;
		categories: { id: string; name: string }[];
		skuCheck: ReturnType<typeof createSkuChecker>;
		price?: Num;
		costPrice?: Num;
		updatedAt?: { retail: Stamp; wholesale: Stamp };
	} = $props();

	let imageUrl = $derived(values.imageUrl ?? "");
</script>

{#if updatedAt && imageUrl}
	<div class="border rounded-md p-4 bg-card">
		<p class="text-sm font-medium mb-2">Vista previa de imagen</p>
		<img src={imageUrl} alt={values.name} class="h-32 w-32 rounded-md object-cover" />
	</div>
{/if}

<div class="border rounded-md p-6 space-y-4 bg-card">
	<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
		<div class="space-y-2">
			<Label for="sku">{updatedAt ? "Código (SKU)" : "Código (SKU / EAN)"}</Label>
			<Input
				id="sku"
				name="sku"
				value={values.sku ?? ""}
				placeholder="Ej. 7790895000430"
				class="font-mono uppercase"
				aria-busy={skuCheck.checking}
				oninput={(e) => skuCheck.schedule(e.currentTarget.value)}
				{...invalid(errors, "sku")}
			/>
			<p class="text-muted-foreground text-sm">
				{updatedAt
					? "Único. Si está mal cargado, corregilo acá."
					: 'Opcional. Dejalo vacío en líneas genéricas (ej. "SKYY SABORIZADOS").'}
			</p>
			{#if skuCheck.conflict}
				<SkuConflictNotice conflict={skuCheck.conflict} />
			{/if}
			<FieldError {errors} name="sku" />
		</div>

		<div class="space-y-2">
			<Label for="name">Nombre Comercial *</Label>
			<Input id="name" name="name" value={values.name ?? ""} placeholder="Ej. Coca-Cola 2L" required {...invalid(errors, "name")} />
			<FieldError {errors} name="name" />
		</div>
	</div>

	<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
		<div class="space-y-2">
			<Label for="categoryId">Categoría *</Label>
			<select
				id="categoryId"
				name="categoryId"
				value={values.categoryId ?? ""}
				required
				class="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
				{...invalid(errors, "categoryId")}
			>
				<option value="" disabled>Seleccione una categoría...</option>
				{#each categories as category (category.id)}
					<option value={category.id}>{category.name}</option>
				{/each}
			</select>
			<FieldError {errors} name="categoryId" />
		</div>

		<div class="space-y-2">
			<Label for="unitLabel">Unidad de Medida *</Label>
			<Input id="unitLabel" name="unitLabel" value={values.unitLabel ?? "unidad"} placeholder="Ej. unidad, caja, kg" required {...invalid(errors, "unitLabel")} />
			<FieldError {errors} name="unitLabel" />
		</div>
	</div>

	<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
		<div class="space-y-2">
			<Label for="price">Precio Minorista ($) *</Label>
			<Input id="price" name="price" type="number" step="0.01" bind:value={price} placeholder="Ej. 1500.00" {...invalid(errors, "price")} />
			{#if updatedAt}
				<p class="text-[0.8rem] text-muted-foreground mt-1">
					{updatedAt.retail
						? `Última modificación: ${formatPriceUpdated(updatedAt.retail)}`
						: "Sin fecha — precio minorista nunca cargado"}
				</p>
			{/if}
			<FieldError {errors} name="price" />
		</div>

		<div class="space-y-2">
			<Label for="wholesalePrice">Precio Mayorista ($)</Label>
			<Input id="wholesalePrice" name="wholesalePrice" type="number" step="0.01" value={values.wholesalePrice ?? ""} placeholder="Ej. 1200.00" {...invalid(errors, "wholesalePrice")} />
			{#if updatedAt}
				<p class="text-[0.8rem] text-muted-foreground mt-1">
					{updatedAt.wholesale
						? `Última modificación: ${formatPriceUpdated(updatedAt.wholesale)}`
						: "Sin fecha — precio mayorista nunca cargado"}
				</p>
			{/if}
			<FieldError {errors} name="wholesalePrice" />
		</div>
	</div>

	<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
		<div class="space-y-2">
			<Label for="costPrice">Costo Unitario ($)</Label>
			<Input id="costPrice" name="costPrice" type="number" step="0.01" bind:value={costPrice} placeholder="Ej. 600.00" {...invalid(errors, "costPrice")} />
			<p class="text-[0.8rem] text-muted-foreground mt-1">
				Costo real por unidad (también sirve para producción propia como el hielo).
			</p>
			<FieldError {errors} name="costPrice" />
		</div>

		<div class="space-y-2">
			<Label for="minStock">Stock Mínimo</Label>
			<Input id="minStock" name="minStock" type="number" step="1" value={values.minStock ?? 0} placeholder="0" {...invalid(errors, "minStock")} />
			<FieldError {errors} name="minStock" />
		</div>
	</div>

	<div class="space-y-2">
		<Label for="imageUrl">URL de Imagen</Label>
		<Input id="imageUrl" name="imageUrl" bind:value={imageUrl} placeholder="https://ejemplo.com/imagen.jpg" {...invalid(errors, "imageUrl")} />
		<FieldError {errors} name="imageUrl" />
	</div>
</div>
