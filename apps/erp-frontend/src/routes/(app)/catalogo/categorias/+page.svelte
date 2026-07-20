<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Form from "$lib/components/ui/form/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { categorySchema } from "./schema";
	import { superForm } from "sveltekit-superforms";
	import { zodClient } from "sveltekit-superforms/adapters";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import Trash2Icon from "@lucide/svelte/icons/trash-2";
	import { enhance as kEnhance } from "$app/forms";

	import type { z } from "zod";

	let { data, form: pageForm } = $props();

	// svelte-ignore state_referenced_locally
	const form = superForm<z.infer<typeof categorySchema>>(data.form as any, {
		// @ts-expect-error Zod version mismatch
		validators: zodClient(categorySchema)
	});

	const { form: formData, enhance } = form;
</script>

<div class="flex items-center justify-between space-y-2 mb-6">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Categorías</h2>
		<p class="text-muted-foreground">Administrá las agrupaciones de tus productos.</p>
	</div>
</div>

<div class="grid grid-cols-1 md:grid-cols-3 gap-6">
	<div class="md:col-span-2 rounded-md border bg-card">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Nombre</Table.Head>
					<Table.Head class="text-center">Estado</Table.Head>
					<Table.Head class="text-right">Acciones</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.categories as category}
					<Table.Row>
						<Table.Cell class="font-medium">{category.name}</Table.Cell>
						<Table.Cell class="text-center">
							{#if category.isActive}
								<Badge variant="default" class="bg-green-600">Activo</Badge>
							{:else}
								<Badge variant="secondary">Inactivo</Badge>
							{/if}
						</Table.Cell>
						<Table.Cell class="text-right">
							{#if category.isActive}
								<form method="POST" action="?/delete" use:kEnhance class="inline">
									<input type="hidden" name="id" value={category.id} />
									<Button type="submit" variant="ghost" size="icon" class="text-destructive hover:text-destructive hover:bg-destructive/10">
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
		<form method="POST" action="?/create" use:enhance class="space-y-4">
			{#if (pageForm as any)?.error}
				<div class="p-3 rounded bg-destructive/10 text-destructive text-sm font-medium">
					{(pageForm as any).error}
				</div>
			{/if}
			<Form.Field {form} name="name">
				<Form.Control>
					{#snippet children({ props })}
						<Form.Label>Nombre de la Categoría</Form.Label>
						<Input {...props} bind:value={$formData.name} placeholder="Ej. Bebidas sin Alcohol" />
					{/snippet}
				</Form.Control>
				<Form.FieldErrors />
			</Form.Field>
			
			<Form.Button class="w-full">
				<PlusIcon class="mr-2 h-4 w-4" />
				Crear Categoría
			</Form.Button>
		</form>
	</div>
</div>
