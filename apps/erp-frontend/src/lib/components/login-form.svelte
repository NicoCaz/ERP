<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Card from "$lib/components/ui/card/index.js";
	import { Label } from "$lib/components/ui/label/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import { cn } from "$lib/utils.js";
	import type { HTMLAttributes } from "svelte/elements";

	let { class: className, form, ...restProps }: HTMLAttributes<HTMLDivElement> & { form?: any } = $props();

	const id = $props.id();
</script>

<div class={cn("flex flex-col gap-6", className)} {...restProps}>
	<Card.Root>
		<Card.Header class="text-center">
			<Card.Title class="text-xl">Acceso al Sistema</Card.Title>
			<Card.Description>Ingresá con tus credenciales</Card.Description>
		</Card.Header>
		<Card.Content>
			<form method="POST" use:enhance class="flex w-full flex-col gap-5">
				{#if form?.error}
					<div class="p-3 text-sm text-red-800 rounded-lg bg-red-50" role="alert">
						{form.error}
					</div>
				{/if}

				<div class="flex w-full flex-col gap-2">
					<Label for="username-{id}">Usuario</Label>
					<Input
						id="username-{id}"
						name="username"
						type="text"
						placeholder="admin"
						value={form?.username ?? ''}
						required
					/>
				</div>

				<div class="flex w-full flex-col gap-2">
					<Label for="password-{id}">Contraseña</Label>
					<Input id="password-{id}" name="password" type="password" required />
				</div>

				<Button type="submit" class="w-full">Ingresar</Button>
			</form>
		</Card.Content>
	</Card.Root>
</div>
