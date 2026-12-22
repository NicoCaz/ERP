<script lang="ts">
	import { enhance } from "$app/forms";
	import { invalidateAll } from "$app/navigation";
	import { page } from "$app/state";
	import CheckIcon from "@lucide/svelte/icons/check";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PageHeader from "$lib/components/page-header.svelte";
	import SearchForm from "$lib/components/search-form.svelte";
	import { RESTOCK_WINDOW_DAYS } from "$lib/restock.js";

	let { data } = $props();

	// Rows stay on screen after saving, so a typo can be fixed on the spot.
	let saved = $state<Record<string, number>>({});
	let errors = $state<Record<string, string>>({});
	let savingId = $state("");
	const searching = $derived(Boolean(page.url.searchParams.get("q")?.trim()));
	const pending = $derived(data.items.filter((item) => !(item.id in saved)).length);
	const percent = $derived(data.progress.total ? Math.round((data.progress.loaded / data.progress.total) * 100) : 0);

	function focusNext(id: string) {
		const next = data.items.slice(data.items.findIndex((item) => item.id === id) + 1).find((item) => !(item.id in saved));
		document.getElementById(`count-${next?.id}`)?.focus();
	}

	async function loadNext() {
		await invalidateAll();
		saved = {};
		errors = {};
		scrollTo({ top: 0 });
	}
</script>

<PageHeader
	title="Contar stock"
	description="Contá lo que hay en el estante y anotá la cantidad. Empezá por arriba: es lo que más se vende."
	back="/inventario"
/>

{#if data.progress.total > 0}
	<div class="mt-4 rounded-lg border bg-card p-4">
		<p class="text-sm font-medium">
			{data.progress.loaded} de tus {data.progress.total} productos más vendidos ya tienen stock cargado
		</p>
		<progress class="mt-2 h-2 w-full accent-green-600" max="100" value={percent} aria-label="Avance del conteo">{percent}%</progress>
	</div>
{/if}

<SearchForm placeholder="Buscar por nombre o código de barras..." total={data.total} noun="producto" preserveParams={["ver"]} />

{#if !searching}
	<div class="mb-4 flex gap-2">
		<Button href="/inventario/conteo" size="sm" variant={data.view === "pendientes" ? "default" : "outline"}>Falta contar</Button>
		<Button href="/inventario/conteo?ver=todos" size="sm" variant={data.view === "todos" ? "default" : "outline"}>Todos</Button>
	</div>
{/if}

<ul class="divide-y rounded-lg border bg-card">
	{#each data.items as item (item.id)}
		{@const count = saved[item.id]}
		<li class="p-3 sm:p-4">
			<form
				method="POST"
				class="flex items-center gap-3"
				use:enhance={({ cancel }) => {
					if (savingId) return cancel();
					savingId = item.id;
					return async ({ result }) => {
						savingId = "";
						if (result.type === "success") {
							saved[item.id] = Number(result.data?.quantity);
							delete errors[item.id];
							focusNext(item.id);
						} else {
							errors[item.id] =
								result.type === "failure" ? String(result.data?.error) : "No se pudo guardar. Revisá internet y probá de nuevo.";
						}
					};
				}}
			>
				<input type="hidden" name="productId" value={item.id} />
				<label for="count-{item.id}" class="min-w-0 flex-1">
					<span class="block font-medium leading-tight">{item.name}</span>
					<span class="block text-xs text-muted-foreground">
						{item.stock === null ? "Sin cargar" : `El sistema dice ${item.stock}`}
						{#if item.sales > 0}· se vendió {item.sales} {item.sales === 1 ? "vez" : "veces"} en {RESTOCK_WINDOW_DAYS} días{/if}
					</span>
					{#if count !== undefined}
						<span class="mt-0.5 flex items-center gap-1 text-sm font-medium text-green-700 dark:text-green-400" role="status">
							<CheckIcon class="size-4" /> Guardado: {count}
						</span>
					{/if}
					{#if errors[item.id]}
						<span class="mt-0.5 block text-sm text-destructive" role="alert">{errors[item.id]}</span>
					{/if}
				</label>
				<Input
					id="count-{item.id}"
					name="quantity"
					inputmode="numeric"
					autocomplete="off"
					maxlength={6}
					placeholder="¿Cuántos?"
					class="h-12 w-24 text-center text-lg placeholder:text-xs"
				/>
				<Button type="submit" class="h-12" variant={count === undefined ? "default" : "outline"} disabled={savingId === item.id}>
					{count === undefined ? "Guardar" : "Corregir"}
				</Button>
			</form>
		</li>
	{:else}
		<li class="p-8 text-center text-muted-foreground">
			{searching ? "No encontramos ese producto. Probá con otra palabra." : "¡Listo! No queda nada por contar."}
		</li>
	{/each}
</ul>

{#if !searching && data.view === "pendientes" && data.total > data.items.length}
	<Button class="mt-4 h-12 w-full" variant={pending === 0 ? "default" : "outline"} onclick={loadNext} disabled={pending === data.items.length}>
		{pending === 0 ? "Seguir con los próximos" : "Actualizar la lista"}
	</Button>
{/if}
