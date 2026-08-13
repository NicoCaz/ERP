<script lang="ts">
	import type { ActionData } from './$types';

	let { form }: { form: ActionData } = $props();
</script>

<div class="flex min-h-svh items-center justify-center bg-gray-50 p-6">
	<div class="w-full max-w-sm">
		<div class="mb-8 text-center">
			<h1 class="text-2xl font-bold text-gray-900">Caja</h1>
			<p class="text-sm text-gray-500">Sede de Bebidas</p>
		</div>

		<form method="POST" class="space-y-4">
			{#if form?.error}
				<div class="rounded-md bg-red-50 p-3 text-sm text-red-700">
					{form.error}
				</div>
			{/if}

			<div>
				<label for="username" class="mb-1 block text-sm font-medium text-gray-700">Usuario</label>
				<input
					id="username"
					name="username"
					type="text"
					value={form?.username ?? ''}
					autocomplete="username"
					required
					class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
				/>
			</div>

			<div>
				<label for="password" class="mb-1 block text-sm font-medium text-gray-700">Contraseña</label>
				<input
					id="password"
					name="password"
					type="password"
					required
					class="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500 focus:outline-none"
				/>
			</div>

			<button
				type="submit"
				class="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 focus:ring-2 focus:ring-blue-300 focus:outline-none"
			>
				Ingresar
			</button>
		</form>
	</div>
</div>
