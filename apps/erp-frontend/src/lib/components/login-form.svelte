<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from "$lib/components/ui/button/index.js";
	import * as Card from "$lib/components/ui/card/index.js";
	import {
		FieldGroup,
		Field,
		FieldLabel,
		FieldDescription,
		FieldSeparator,
	} from "$lib/components/ui/field/index.js";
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
			<form method="POST" use:enhance>
				<FieldGroup>
					{#if form?.error}
						<div class="p-3 mb-4 text-sm text-red-800 rounded-lg bg-red-50" role="alert">
							{form.error}
						</div>
					{/if}
					
					<Field>
						<FieldLabel for="username-{id}">Usuario</FieldLabel>
						<Input 
							id="username-{id}" 
							name="username"
							type="text" 
							placeholder="admin" 
							value={form?.username ?? ''}
							required 
						/>
					</Field>
					
					<Field>
						<div class="flex items-center">
							<FieldLabel for="password-{id}">Contraseña</FieldLabel>
						</div>
						<Input 
							id="password-{id}" 
							name="password"
							type="password" 
							required 
						/>
					</Field>
					
					<Field>
						<Button type="submit">Ingresar</Button>
					</Field>
				</FieldGroup>
			</form>
		</Card.Content>
	</Card.Root>
</div>
