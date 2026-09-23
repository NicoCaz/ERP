<script lang="ts" module>
	export type FieldErrors = Partial<Record<string, string[]>> | undefined;

	/** aria-invalid + aria-describedby del input `name`, apuntando al <FieldError> del mismo campo. */
	export function invalid(errors: FieldErrors, name: string) {
		return errors?.[name]?.length ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {};
	}
</script>

<script lang="ts">
	let { errors, name }: { errors: FieldErrors; name: string } = $props();

	const messages = $derived(errors?.[name] ?? []);
</script>

{#if messages.length}
	<div id="{name}-error" class="text-destructive text-sm font-medium">
		{#each messages as message (message)}
			<div>{message}</div>
		{/each}
	</div>
{/if}
