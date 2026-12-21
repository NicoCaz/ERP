<script lang="ts" module>
	export type EntityComboboxItem = {
		value: string;
		label: string;
		keywords?: string;
		sku?: string | null;
		barcode?: string | null;
	};

	export function toProductItems(
		products: Array<{ id: string; name: string; sku?: string | null; barcode?: string | null }>
	): EntityComboboxItem[] {
		return products.map((product) => {
			const sku = product.sku ?? "";
			return {
				value: product.id,
				sku,
				barcode: product.barcode,
				label: sku ? `[${sku}] ${product.name}` : product.name,
				keywords: `${sku} ${product.barcode ?? ""} ${product.name}`
			};
		});
	}

	export function toClientItems(
		clients: Array<{
			id: string;
			name: string;
			businessName?: string | null;
			cuit?: string | null;
		}>
	): EntityComboboxItem[] {
		return clients.map((client) => ({
			value: client.id,
			label: client.businessName || client.name,
			keywords: `${client.name} ${client.businessName ?? ""} ${client.cuit ?? ""}`
		}));
	}
</script>

<script lang="ts">
	import { Combobox } from "bits-ui";
	import CheckIcon from "@lucide/svelte/icons/check";
	import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
	import type { HTMLInputAttributes } from "svelte/elements";
	import { cn } from "$lib/utils.js";

	const RESULT_LIMIT = 100;
	let popup = $state<HTMLDivElement | null>(null);

	let {
		value = $bindable(""),
		items = [],
		placeholder = "Escribí para buscar...",
		emptyText = "Sin resultados.",
		name = "",
		required = false,
		disabled = false,
		id = undefined,
		class: className,
		...restProps
	}: {
		value?: string;
		items?: EntityComboboxItem[];
		placeholder?: string;
		emptyText?: string;
		name?: string;
		required?: boolean;
		disabled?: boolean;
		id?: string;
		class?: string;
	} & Omit<HTMLInputAttributes, "value" | "name" | "id" | "required" | "disabled"> = $props();

	let query = $state("");
	let inputEpoch = $state(0);
	let lastValue = $state(value);
	let open = $state(false);
	let navigatedWithKeys = false;

	function fold(text: string): string {
		return text
			.toLowerCase()
			.normalize("NFD")
			.replace(/\p{M}/gu, "")
			.replace(/\s+/g, " ")
			.trim();
	}

	const results = $derived.by(() => {
		const q = fold(query);
		const words = q ? q.split(" ").filter(Boolean) : [];
		const selected = value ? items.find((item) => item.value === value) : undefined;
		const out: EntityComboboxItem[] = [];
		for (const item of items) {
			if (words.length === 0) {
				out.push(item);
			} else {
				const hay = fold(`${item.label} ${item.keywords ?? ""}`);
				if (words.every((w) => hay.includes(w))) out.push(item);
			}
			if (out.length > RESULT_LIMIT) break;
		}
		const truncated = out.length > RESULT_LIMIT;
		if (truncated) out.pop();
		if (selected && !out.some((item) => item.value === selected.value)) {
			out.unshift(selected);
		}
		return { items: out, truncated };
	});

	$effect(() => {
		const current = value ?? "";
		if (!open || current !== lastValue) navigatedWithKeys = false;
		if (lastValue && !current) {
			inputEpoch += 1;
			query = "";
			open = false;
		} else if (current !== lastValue) {
			query = "";
		}
		lastValue = current;
	});
</script>

{#key inputEpoch}
	<Combobox.Root
		type="single"
		bind:value
		bind:open
		{name}
		{required}
		{disabled}
		allowDeselect={false}
	>
		<div class="relative">
			<Combobox.Input
				{id}
				{placeholder}
				autocomplete="off"
				spellcheck={false}
				clearOnDeselect={true}
				defaultValue={items.find((i) => i.value === value)?.label}
				class={cn(
					"border-input bg-transparent dark:bg-input/30 focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 disabled:bg-input/50 placeholder:text-muted-foreground h-8 w-full rounded-lg border py-1 pr-8 pl-2.5 text-base outline-none transition-colors focus-visible:ring-3 aria-invalid:ring-3 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
					className
				)}
				oninput={(event) => {
					navigatedWithKeys = false;
					query = event.currentTarget.value;
					open = true;
				}}
				onkeydown={(event) => {
					if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
						navigatedWithKeys = true;
					}
					if (event.key === "Enter") {
						const trimmed = query.trim();
						if (!trimmed || (navigatedWithKeys && popup?.querySelector("[data-highlighted]"))) return;
						const exact = items.find((i) => i.barcode === trimmed || i.sku === trimmed);
						event.preventDefault();
						const match = exact ?? results.items[0];
						if (match) {
							value = match.value;
							query = "";
							open = false;
						}
					}
				}}
				onfocus={() => {
					open = true;
				}}
				onclick={() => {
					open = true;
				}}
				{...restProps}
			/>
			<Combobox.Trigger aria-label="Mostrar opciones" class="absolute top-1/2 right-2 -translate-y-1/2 opacity-50 hover:opacity-100 transition-opacity">
				<ChevronsUpDownIcon class="size-4" />
			</Combobox.Trigger>
		</div>
		<Combobox.Portal>
			<Combobox.Content
				class="bg-popover text-popover-foreground z-50 max-h-72 w-(--bits-floating-anchor-width) origin-(--bits-select-content-transform-origin) overflow-hidden rounded-md border shadow-md outline-hidden"
				sideOffset={4}
			>
				<Combobox.Viewport bind:ref={popup} class="max-h-72 overflow-y-auto p-1">
					{#each results.items as item (item.value)}
						<Combobox.Item
							value={item.value}
							label={item.label}
							class="data-highlighted:bg-accent data-highlighted:text-accent-foreground relative flex w-full cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50"
						>
							{#snippet children({ selected })}
								<span class="absolute left-2 flex size-4 items-center justify-center">
									<CheckIcon class={cn("size-4", !selected && "text-transparent")} />
								</span>
								<span class="break-words" title={item.label}>{item.label}</span>
							{/snippet}
						</Combobox.Item>
					{:else}
						<div class="text-muted-foreground py-6 text-center text-sm">{emptyText}</div>
					{/each}
					{#if results.truncated}
						<p class="text-muted-foreground p-2 text-xs">Se muestran hasta {RESULT_LIMIT} resultados. Refiná la búsqueda.</p>
					{/if}
				</Combobox.Viewport>
			</Combobox.Content>
		</Combobox.Portal>
	</Combobox.Root>
{/key}
