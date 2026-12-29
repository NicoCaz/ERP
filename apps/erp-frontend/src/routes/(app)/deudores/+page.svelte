<script lang="ts">
	import PageHeader from '$lib/components/page-header.svelte';
	import Accounts from '$lib/components/deudores/accounts.svelte';
	import ImportDeudores from '$lib/components/deudores/import-deudores.svelte';

	let revision = $state(0);
</script>

<svelte:head><title>Deudores · Administración</title></svelte:head>

<PageHeader class="mb-6 print:hidden" title="Deudores" description="Cuentas corrientes y envases retornables. Los cobros en efectivo se registran en Caja Local.">
	<ImportDeudores onimported={() => revision++} />
</PageHeader>
<Accounts {revision} />
