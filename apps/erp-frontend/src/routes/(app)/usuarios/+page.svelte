<script lang="ts">
	import ConfirmDialog, { FormConfirmation } from "$lib/components/confirm-dialog.svelte";
	import { enhance } from "$app/forms";
	import type { SubmitFunction } from "@sveltejs/kit";
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import PageHeader from "$lib/components/page-header.svelte";
	import ActiveBadge from "$lib/components/active-badge.svelte";
	import { ROLES, ROLE_LABELS } from "$lib/labels";
	import { formatDate } from "$lib/format-price";
	import { page } from "$app/state";
	import SearchForm from "$lib/components/search-form.svelte";
	import SortHeader from "$lib/components/sort-header.svelte";
	import { listParams } from "$lib/list-params";
	import { matchesQuery, sortRows } from "$lib/table-sort";

	let { data, form } = $props();

	type User = (typeof data.users)[number];
	const SORTS: Record<string, (u: User) => unknown> = {
		username: (u) => u.username,
		role: (u) => ROLE_LABELS[u.role] ?? u.role,
		active: (u) => u.isActive,
		created: (u) => u.createdAt
	};
	const lp = $derived(listParams(page.url));
	const users = $derived(
		sortRows(
			data.users.filter((u) => matchesQuery(lp.q, u.username, ROLE_LABELS[u.role] ?? u.role)),
			Object.hasOwn(SORTS, lp.order) ? SORTS[lp.order] : undefined,
			lp.sort
		)
	);

	let dialog = $state<"create" | "password" | null>(null);
	let passwordUser = $state<{ id: string; username: string } | null>(null);
	let saving = $state(false);

	// Los diálogos se cierran solos cuando la action sale bien; la lista se recarga por invalidateAll.
	const submitDialog: SubmitFunction = () => {
		saving = true;
		return async ({ result, update }) => {
			await update();
			saving = false;
			if (result.type === "success") dialog = null;
		};
	};

	const confirmation = new FormConfirmation();
</script>

<PageHeader title="Usuarios" description="Gestioná las cuentas de usuario del sistema." class="mb-4">
	<Button onclick={() => (dialog = "create")}>
		<PlusIcon class="mr-2 h-4 w-4" />
		Nuevo Usuario
	</Button>
</PageHeader>

<SearchForm placeholder="Buscar por usuario o rol..." total={users.length} noun="usuario" />

{#if form?.error}
	<div class="p-3 mb-4 rounded-md bg-destructive/10 text-destructive text-sm font-medium">
		{form.error}
	</div>
{/if}

<div class="rounded-md border bg-card">
	<Table.Root class="tabular-nums">
		<Table.Header>
			<Table.Row>
				<Table.Head><SortHeader label="Usuario" column="username" /></Table.Head>
				<Table.Head><SortHeader label="Rol" column="role" /></Table.Head>
				<Table.Head><SortHeader label="Estado" column="active" /></Table.Head>
				<Table.Head><SortHeader label="Fecha Creación" column="created" /></Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each users as user (user.id)}
				<Table.Row>
					<Table.Cell class="font-medium">{user.username}</Table.Cell>
					<Table.Cell>
						<form
							method="POST"
							action="?/role"
							use:enhance={(args) => confirmation.submit(
								(fields) => `¿Cambiar el rol de ${user.username} a ${ROLE_LABELS[String(fields.get("role"))] ?? fields.get("role")}?`,
								() => { (args.formElement.elements.namedItem("role") as HTMLSelectElement).value = user.role; }
							)(args)}
						>
							<input type="hidden" name="id" value={user.id} />
							<select
								name="role"
								aria-label="Rol de {user.username}"
								class="rounded-md border border-input bg-background px-2 py-1 text-sm"
								value={user.role}
								disabled={confirmation.submitting}
								onchange={(e) => e.currentTarget.form?.requestSubmit()}
							>
								{#each ROLES as role}
									<option value={role}>{ROLE_LABELS[role] ?? role}</option>
								{/each}
							</select>
						</form>
					</Table.Cell>
					<Table.Cell><ActiveBadge active={user.isActive} /></Table.Cell>
					<Table.Cell>{formatDate(user.createdAt)}</Table.Cell>
					<Table.Cell class="text-right space-x-2">
						<Button
							variant="outline"
							size="sm"
							onclick={() => {
								passwordUser = user;
								dialog = "password";
							}}
						>
							Cambiar Contraseña
						</Button>
						<form method="POST" action="?/toggle" use:enhance={confirmation.submit(() => user.isActive ? `¿Desactivar a ${user.username}?` : '')} class="inline">
							<input type="hidden" name="id" value={user.id} />
							<input type="hidden" name="isActive" value={!user.isActive} />
							<Button type="submit" disabled={confirmation.submitting} variant={user.isActive ? "destructive" : "default"} size="sm">
								{user.isActive ? 'Desactivar' : 'Activar'}
							</Button>
						</form>
					</Table.Cell>
				</Table.Row>
			{:else}
				<Table.Row>
					<Table.Cell colspan={5} class="h-24 text-center">
						No hay usuarios registrados.
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
</div>

<Dialog.Root open={dialog === "create"} onOpenChange={(o) => (dialog = o ? "create" : null)}>
	<Dialog.Content class="sm:max-w-md">
		<form method="POST" action="?/create" use:enhance={submitDialog}>
			<Dialog.Header>
				<Dialog.Title>Nuevo Usuario</Dialog.Title>
				<Dialog.Description>Creá una nueva cuenta de acceso al sistema.</Dialog.Description>
			</Dialog.Header>
			<div class="space-y-4 py-4">
				{#if form?.createError}
					<div class="p-3 rounded-md bg-destructive/10 text-destructive text-sm font-medium">
						{form.createError}
					</div>
				{/if}
				<div class="space-y-2">
					<label for="new-username" class="text-sm font-medium">Usuario</label>
					<Input id="new-username" name="username" placeholder="nombre_de_usuario" required />
				</div>
				<div class="space-y-2">
					<label for="new-password" class="text-sm font-medium">Contraseña</label>
					<Input id="new-password" name="password" type="password" placeholder="••••••••" required minlength={6} />
				</div>
				<div class="space-y-2">
					<label for="new-role" class="text-sm font-medium">Rol</label>
					<select
						id="new-role"
						name="role"
						value={ROLES[2]}
						class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
					>
						{#each ROLES as role}
							<option value={role}>{ROLE_LABELS[role] ?? role}</option>
						{/each}
					</select>
				</div>
			</div>
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (dialog = null)}>Cancelar</Button>
				<Button type="submit" disabled={saving}>
					{saving ? 'Creando...' : 'Crear Usuario'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root open={dialog === "password"} onOpenChange={(o) => (dialog = o ? "password" : null)}>
	<Dialog.Content class="sm:max-w-md">
		<form method="POST" action="?/password" use:enhance={submitDialog}>
			<input type="hidden" name="id" value={passwordUser?.id} />
			<Dialog.Header>
				<Dialog.Title>Cambiar Contraseña</Dialog.Title>
				<Dialog.Description>Nueva contraseña para {passwordUser?.username}.</Dialog.Description>
			</Dialog.Header>
			<div class="space-y-4 py-4">
				{#if form?.passwordError}
					<div class="p-3 rounded-md bg-destructive/10 text-destructive text-sm font-medium">
						{form.passwordError}
					</div>
				{/if}
				<div class="space-y-2">
					<label for="reset-password" class="text-sm font-medium">Nueva Contraseña</label>
					<Input id="reset-password" name="password" type="password" placeholder="••••••••" required minlength={6} />
				</div>
			</div>
			<Dialog.Footer>
				<Button type="button" variant="outline" onclick={() => (dialog = null)}>Cancelar</Button>
				<Button type="submit" disabled={saving}>
					{saving ? 'Guardando...' : 'Guardar'}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>

<ConfirmDialog
	open={!!confirmation.description}
	title="Confirmar acción"
	description={confirmation.description}
	onconfirm={() => confirmation.answer(true)}
	oncancel={() => confirmation.answer(false)}
/>
