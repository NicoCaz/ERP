<script lang="ts">
	import DaySummaryTicket from '$lib/components/caja/day-summary-ticket.svelte';

	let { data } = $props();

	const sources = [
		{ value: 'BO', label: 'Pedidos (backoffice)' },
		{ value: 'CAJA_1', label: 'Caja 1' },
		{ value: 'CAJA_2', label: 'Caja 2' },
		{ value: 'DISTRIBUIDORA', label: 'Caja Distribuidora' },
	];
</script>

<DaySummaryTicket {data} label={data.label} back="/ventas/pedidos" {sources} />
