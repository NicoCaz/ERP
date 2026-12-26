<script lang="ts">
	import { formatDate, formatMoney } from "$lib/format-price";

	type Order = {
		id: string;
		orderNumber: number;
		quoteName: string | null;
		createdAt: Date;
		total: string;
		client: { name: string; businessName: string | null; address: string | null };
	};
	let { orders, selected = $bindable([]) }: { orders: Order[]; selected?: string[] } = $props();
</script>

<!-- The native `orderIds` checkboxes are what the form posts. -->
<div class="max-h-96 divide-y overflow-y-auto rounded-md border">
	{#each orders as order (order.id)}
		<label class="flex cursor-pointer items-start gap-3 p-3 text-sm hover:bg-muted/50 has-checked:bg-muted">
			<input type="checkbox" name="orderIds" value={order.id} bind:group={selected} class="mt-0.5 size-5 shrink-0" />
			<span class="min-w-0 flex-1">
				<span class="flex justify-between gap-3 font-semibold">
					<span>{order.quoteName || order.client.businessName || order.client.name}</span>
					<span class="shrink-0 tabular-nums">{formatMoney(order.total)}</span>
				</span>
				<span class="block text-xs text-muted-foreground">
					#{order.orderNumber} del {formatDate(order.createdAt)} · {order.client.address || 'Sin dirección cargada'}
				</span>
			</span>
		</label>
	{/each}
</div>
