<script lang="ts">
	import DaySummaryTicket from '$lib/components/caja/day-summary-ticket.svelte';

	let { data } = $props();
</script>

<DaySummaryTicket {data} label="Caja Distribuidora" back="/caja/distribuidora" />
