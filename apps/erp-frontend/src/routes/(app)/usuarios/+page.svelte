<script lang="ts">
	import * as Table from "$lib/components/ui/table/index.js";
	import * as Dialog from "$lib/components/ui/dialog/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Input } from "$lib/components/ui/input/index.js";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import { api } from "$lib/services/api";

	interface User {
		id: string;
		username: string;
		role: string;
		isActive: boolean;
		createdAt: string;
	}

	interface PageData {
		users: User[];
		token: string;
	}

	let { data }: { data: PageData } = $props();

	const ROLES = ['PROPIETARIO', 'ADMIN', 'CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA'] as const;

	let users = $state<User[]>(data.users);
	let showModal = $state(false);
	let newUsername = $state('');
	let newPassword = $state('');
	let newRole = $state<string>(ROLES[2]);
	let saving = $state(false);
	let errorMsg = $state('');

	let showPasswordModal = $state(false);
	let passwordUser = $state<User | null>(null);
	let newUserPassword = $state('');
	let passwordSaving = $state(false);
	let passwordErrorMsg = $state('');

	function openPasswordModal(user: User) {
		passwordUser = user;
		newUserPassword = '';
		passwordErrorMsg = '';
		showPasswordModal = true;
	}

	async function resetPassword() {
		if (!passwordUser) return;
		if (!newUserPassword || newUserPassword.length < 6) {
			passwordErrorMsg = 'La contraseña debe tener al menos 6 caracteres.';
			return;
		}
		passwordSaving = true;
		passwordErrorMsg = '';
		try {
			await api.patch<User>(
				`/users/${passwordUser.id}`,
				{ password: newUserPassword },
				{ token: data.token }
			);
			showPasswordModal = false;
		} catch (e) {
			passwordErrorMsg = (e as Error).message;
		} finally {
			passwordSaving = false;
		}
	}

	async function createUser() {
		if (!newUsername || !newPassword || !newRole) {
			errorMsg = 'Todos los campos son obligatorios.';
			return;
		}
		saving = true;
		errorMsg = '';
		try {
			const user = await api.post<User>(
				'/users',
				{ username: newUsername, password: newPassword, role: newRole },
				{ token: data.token }
			);
			users = [...users, user];
			showModal = false;
			newUsername = '';
			newPassword = '';
			newRole = ROLES[2];
		} catch (e) {
			errorMsg = (e as Error).message;
		} finally {
			saving = false;
		}
	}

	async function toggleActive(user: User) {
		try {
			const updated = await api.patch<User>(
				`/users/${user.id}`,
				{ isActive: !user.isActive },
				{ token: data.token }
			);
			users = users.map(u => u.id === updated.id ? updated : u);
		} catch (e) {
			console.error(e);
		}
	}

	async function updateRole(user: User, role: string) {
		try {
			const updated = await api.patch<User>(
				`/users/${user.id}`,
				{ role },
				{ token: data.token }
			);
			users = users.map(u => u.id === updated.id ? updated : u);
		} catch (e) {
			console.error(e);
		}
	}

	function formatDate(dateStr: string): string {
		return new Date(dateStr).toLocaleDateString('es-AR', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric'
		});
	}
</script>

<div class="flex items-center justify-between mb-4">
	<div>
		<h2 class="text-3xl font-bold tracking-tight">Usuarios</h2>
		<p class="text-muted-foreground">Gestioná las cuentas de usuario del sistema.</p>
	</div>
	<Button onclick={() => (showModal = true)}>
		<PlusIcon class="mr-2 h-4 w-4" />
		Nuevo Usuario
	</Button>
</div>

<div class="rounded-md border bg-card">
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>Usuario</Table.Head>
				<Table.Head>Rol</Table.Head>
				<Table.Head>Estado</Table.Head>
				<Table.Head>Fecha Creación</Table.Head>
				<Table.Head class="text-right">Acciones</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each users as user (user.id)}
				<Table.Row>
					<Table.Cell class="font-medium">{user.username}</Table.Cell>
					<Table.Cell>
						<select
							class="rounded-md border border-input bg-background px-2 py-1 text-sm"
							value={user.role}
							onchange={(e) => updateRole(user, (e.target as HTMLSelectElement).value)}
						>
							{#each ROLES as role}
								<option value={role}>{role}</option>
							{/each}
						</select>
					</Table.Cell>
					<Table.Cell>
						{#if user.isActive}
							<Badge variant="default" class="bg-green-600 hover:bg-green-700">Activo</Badge>
						{:else}
							<Badge variant="secondary">Inactivo</Badge>
						{/if}
					</Table.Cell>
					<Table.Cell>{formatDate(user.createdAt)}</Table.Cell>
					<Table.Cell class="text-right space-x-2">
						<Button variant="outline" size="sm" onclick={() => openPasswordModal(user)}>
							Cambiar Contraseña
						</Button>
						<Button
							variant={user.isActive ? "destructive" : "default"}
							size="sm"
							onclick={() => toggleActive(user)}
						>
							{user.isActive ? 'Desactivar' : 'Activar'}
						</Button>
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

<Dialog.Root bind:open={showModal}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Nuevo Usuario</Dialog.Title>
			<Dialog.Description>Creá una nueva cuenta de acceso al sistema.</Dialog.Description>
		</Dialog.Header>
		<div class="space-y-4 py-4">
			{#if errorMsg}
				<div class="p-3 rounded-md bg-destructive/10 text-destructive text-sm font-medium">
					{errorMsg}
				</div>
			{/if}
			<div class="space-y-2">
				<label for="new-username" class="text-sm font-medium">Usuario</label>
				<Input id="new-username" bind:value={newUsername} placeholder="nombre_de_usuario" />
			</div>
			<div class="space-y-2">
				<label for="new-password" class="text-sm font-medium">Contraseña</label>
				<Input id="new-password" type="password" bind:value={newPassword} placeholder="••••••••" />
			</div>
			<div class="space-y-2">
				<label for="new-role" class="text-sm font-medium">Rol</label>
				<select
					id="new-role"
					class="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
					bind:value={newRole}
				>
					{#each ROLES as role}
						<option value={role}>{role}</option>
					{/each}
				</select>
			</div>
		</div>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (showModal = false)}>Cancelar</Button>
			<Button onclick={createUser} disabled={saving}>
				{saving ? 'Creando...' : 'Crear Usuario'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={showPasswordModal}>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Cambiar Contraseña</Dialog.Title>
			<Dialog.Description>Nueva contraseña para {passwordUser?.username}.</Dialog.Description>
		</Dialog.Header>
		<div class="space-y-4 py-4">
			{#if passwordErrorMsg}
				<div class="p-3 rounded-md bg-destructive/10 text-destructive text-sm font-medium">
					{passwordErrorMsg}
				</div>
			{/if}
			<div class="space-y-2">
				<label for="reset-password" class="text-sm font-medium">Nueva Contraseña</label>
				<Input id="reset-password" type="password" bind:value={newUserPassword} placeholder="••••••••" />
			</div>
		</div>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (showPasswordModal = false)}>Cancelar</Button>
			<Button onclick={resetPassword} disabled={passwordSaving}>
				{passwordSaving ? 'Guardando...' : 'Guardar'}
			</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
