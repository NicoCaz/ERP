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
	let n = $state(count);
	let pending = $state<Row[]>([]);
	let history = $state<Row[]>([]);
	let dlg = $state<HTMLDialogElement | null>(null);

	async function loadList() {
		const res = await fetch('/caja/api/price-signs');
		if (!res.ok) return;
		const data = await res.json();
		pending = data.pending;
		history = data.history;
		n = data.pending.length;
	}

	// Solo el numerito. No toca la página de la caja ni el modal.
	async function pollCount() {
		if (dlg?.open) return;
		const res = await fetch('/caja/api/price-signs?count', { cache: 'no-store' });
		if (!res.ok) return;
		n = (await res.json()).n;
	}

	$effect(() => {
		const t = setInterval(pollCount, 20000);
		return () => clearInterval(t);
	});

	async function open() {
		await loadList();
		dlg?.showModal();
	}

	async function ack(id: string) {
		const res = await fetch('/caja/api/price-signs', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id })
		});
		if (!res.ok) return;
		const data = await res.json();
		pending = data.pending;
		history = data.history;
		n = data.pending.length;
	}
</script>

<button type="button" class="relative text-gray-500 hover:text-gray-900" onclick={open} aria-label="Carteles de precio">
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
		{#if pending.length === 0}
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
						<button type="button" class="mt-2 rounded bg-gray-900 px-2 py-1 text-xs text-white" onclick={() => ack(row.id)}>
							Ya cambié el cartel
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if history.length > 0}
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
