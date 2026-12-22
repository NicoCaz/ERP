<script lang="ts">
	import OrderForm from "./order-form.svelte";

	let { data, form } = $props();
</script>

<!-- "Nuevo Pedido" from an open quote is the same route: without the key, the cart of the quote would stay. -->
{#key `${data.quote?.id}:${data.quote?.edit}`}
	<OrderForm {data} {form} />
{/key}
