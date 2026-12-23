<script lang="ts">
	import DaySummaryTicket from '$lib/components/caja/day-summary-ticket.svelte';

	let { data } = $props();

	const sources = [
		{ value: 'BO', label: 'Pedidos (backoffice)' },
		{ value: 'CAJA_1', label: 'Caja 1' },
		{ value: 'CAJA_2', label: 'Caja 2' },
		{ value: 'CAJA_3', label: 'Caja 3' },
		{ value: 'CAJA_4', label: 'Caja 4' },
		{ value: 'LOCAL', label: 'Todas las cajas locales' },
		{ value: 'DISTRIBUIDORA', label: 'Caja Distribuidora' },
	];
</script>

<DaySummaryTicket {data} label={data.label} back="/ventas/pedidos" {sources} canReconcile />
