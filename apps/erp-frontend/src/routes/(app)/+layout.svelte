<script lang="ts">
	import AppSidebar from "$lib/components/app-sidebar.svelte";
	import NavUser from "$lib/components/nav-user.svelte";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import { Separator } from "$lib/components/ui/separator/index.js";
	let { children, data } = $props();

	const ROLE_LABELS: Record<string, string> = {
		PROPIETARIO: 'Propietario',
		ADMIN: 'Administrador',
		CAJERO_LOCAL: 'Cajero Local',
		CAJERO_DISTRIBUIDORA: 'Cajero Distribuidora'
	};
</script>

<Sidebar.Provider>
	<AppSidebar role={data.user?.role} />
	<Sidebar.Inset>
		<header class="bg-background flex h-14 shrink-0 items-center gap-3 border-b px-4">
			<Sidebar.Trigger class="size-11 cursor-pointer" />
			<Separator orientation="vertical" class="h-5" />
			<a
				href="/"
				class="text-foreground min-w-0 cursor-pointer truncate text-sm font-semibold outline-none transition-opacity duration-200 hover:opacity-80 focus-visible:ring-ring/50 rounded-sm focus-visible:ring-3"
			>
				Sede de Bebidas
			</a>
			{#if data.user}
				<div class="ms-auto">
					<NavUser
						user={data.user}
						roleLabel={ROLE_LABELS[data.user.role] ?? data.user.role}
					/>
				</div>
			{/if}
		</header>
		<div class="flex flex-1 flex-col gap-4 p-4">
			{@render children()}
		</div>
	</Sidebar.Inset>
</Sidebar.Provider>
