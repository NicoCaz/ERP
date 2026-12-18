<script lang="ts">
	import { Bell } from '@lucide/svelte';
	import { formatDateTime, formatMoney } from '$lib/format-price';

	type Row = {
		id: string;
		productName: string;
		tierName: string;
		oldPrice: string;
		newPrice: string;
		createdAt: string;
		acknowledgedAt: string | null;
	};

	let { count = 0 }: { count?: number } = $props();
	let n = $derived(count);
	let loading = $state(false);
	let saving = $state('');
	let error = $state('');
	let pending = $state<Row[]>([]);
	let history = $state<Row[]>([]);
	let dlg = $state<HTMLDialogElement | null>(null);

	async function refresh(id?: string) {
		if (loading || saving) return;
		error = '';
		loading = !id;
		saving = id ?? '';
		try {
			const res = await fetch('/caja/api/price-signs', id ? {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id })
			} : { cache: 'no-store' });
			if (!res.ok) throw new Error();
			const data = await res.json();
			pending = data.pending;
			history = data.history;
			n = pending.length;
		} catch {
			error = id ? 'No se pudo confirmar el cambio.' : 'No se pudieron cargar los carteles.';
		} finally {
			loading = false;
			saving = '';
		}
	}

	// Solo el numerito. No toca la página de la caja ni el modal.
	async function pollCount() {
		if (dlg?.open) return;
		const res = await fetch('/caja/api/price-signs?count', { cache: 'no-store' });
		if (!res.ok) return;
		n = (await res.json()).n;
	}

	$effect(() => {
		const t = setInterval(() => pollCount().catch(() => {}), 20000);
		return () => clearInterval(t);
	});

	function open() {
		dlg?.showModal();
		void refresh();
	}
</script>

<button type="button" class="relative grid size-9 place-items-center rounded focus-visible:ring-3 text-gray-500 hover:text-gray-900" onclick={open} aria-label="Carteles de precio">
	<Bell size={18} />
	{#if n > 0}
		<span class="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{n}</span>
	{/if}
</button>

<dialog
	bind:this={dlg}
	class="fixed top-1/2 left-1/2 m-0 w-[min(32rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white p-0 shadow-xl"
>
	<div class="flex items-center justify-between border-b px-4 py-3">
		<h2 class="text-sm font-bold">Cambiar cartel del local</h2>
		<button type="button" class="text-xs text-gray-500" onclick={() => dlg?.close()}>Cerrar</button>
	</div>
	<div class="max-h-[70vh] overflow-y-auto px-4 py-3">
		{#if error}
			<p role="alert" class="text-sm text-destructive">{error}</p>
		{/if}
		{#if loading}
			<p role="status">Cargando carteles…</p>
		{:else if pending.length === 0 && !error}
			<p class="text-sm text-gray-500">Nada pendiente.</p>
		{:else}
			<ul class="space-y-3">
				{#each pending as row (row.id)}
					<li class="rounded border p-3 text-sm">
						<p class="font-semibold">{row.productName}</p>
						<p class="text-xs text-gray-500">{row.tierName} · {formatDateTime(row.createdAt)}</p>
						<p class="mt-1">
							<span class="text-gray-400 line-through">{formatMoney(row.oldPrice)}</span>
							<span class="mx-1">→</span>
							<span class="font-bold">{formatMoney(row.newPrice)}</span>
						</p>
						<button type="button" class="mt-2 min-h-9 rounded focus-visible:ring-3 disabled:opacity-60 bg-gray-900 px-2 py-1 text-xs text-white" disabled={!!saving} onclick={() => refresh(row.id)}>
							{saving === row.id ? 'Guardando…' : 'Ya cambié el cartel'}
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if !loading && history.length > 0}
			<h3 class="mt-4 text-xs font-semibold text-gray-400">Historial</h3>
			<ul class="mt-2 space-y-2">
				{#each history as row (row.id)}
					<li class="text-xs text-gray-400">
						{row.productName} · {row.tierName} · {formatMoney(row.oldPrice)} → {formatMoney(row.newPrice)}
						<span class="block">{formatDateTime(row.acknowledgedAt ?? row.createdAt)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</dialog>

<style>
	dialog::backdrop {
		background: rgb(0 0 0 / 0.28);
		backdrop-filter: blur(8px);
	}
</style>
