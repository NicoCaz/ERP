<script lang="ts">
	import ConfirmDialog, { FormConfirmation } from "$lib/components/confirm-dialog.svelte";
	import { enhance } from "$app/forms";
	import * as Table from "$lib/components/ui/table/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import ActiveBadge from "$lib/components/active-badge.svelte";
	import FieldError, { invalid } from "$lib/components/field-error.svelte";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import Trash2Icon from "@lucide/svelte/icons/trash-2";

	let { data, form } = $props();

	const confirmation = new FormConfirmation();
</script>

<PageHeader title="Categorías" description="Administrá las agrupaciones de tus productos." />

<div class="grid grid-cols-1 md:grid-cols-3 gap-6">
	<div class="md:col-span-2 rounded-md border bg-card">
		<Table.Root class="tabular-nums">
			<Table.Header>
				<Table.Row>
					<Table.Head>Nombre</Table.Head>
					<Table.Head class="text-center">Estado</Table.Head>
					<Table.Head class="text-right">Acciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.categories as category (category.id)}
					<Table.Row>
						<Table.Cell class="font-medium">{category.name}</Table.Cell>
						<Table.Cell class="text-center"><ActiveBadge active={category.isActive} /></Table.Cell>
						<Table.Cell class="text-right">
							{#if category.isActive}
								<form method="POST" action="?/delete" use:enhance={confirmation.submit(() => `¿Eliminar la categoría ${category.name}?`)} class="inline">
									<input type="hidden" name="id" value={category.id} />
									<Button type="submit" disabled={confirmation.submitting} variant="ghost" size="icon" aria-label="Eliminar {category.name}" class="text-destructive hover:text-destructive hover:bg-destructive/10">
										<Trash2Icon class="h-4 w-4" />
									</Button>
								</form>
							{/if}
						</Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row>
						<Table.Cell colspan={3} class="h-24 text-center">
							No hay categorías creadas.
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>

	<div class="rounded-md border p-4 bg-card h-fit">
		<h3 class="font-bold text-lg mb-4">Nueva Categoría</h3>
		<form method="POST" action="?/create" use:enhance={confirmation.submit('')} class="space-y-4">
			{#if form?.error}
				<div class="p-3 rounded bg-destructive/10 text-destructive text-sm font-medium">
					{form.error}
				</div>
			{/if}
			<div class="space-y-2">
				<Label for="name">Nombre de la Categoría</Label>
				<Input id="name" name="name" value={form?.values?.name ?? ""} placeholder="Ej. Bebidas sin Alcohol" required {...invalid(form?.errors, "name")} />
				<FieldError errors={form?.errors} name="name" />
			</div>

			<Button type="submit" disabled={confirmation.submitting} class="w-full">
				<PlusIcon class="mr-2 h-4 w-4" />
				Crear Categoría
			</Button>
		</form>
	</div>
</div>

<ConfirmDialog
	open={!!confirmation.description}
	title="Confirmar acción"
	description={confirmation.description}
	onconfirm={() => confirmation.answer(true)}
	oncancel={() => confirmation.answer(false)}
/>
