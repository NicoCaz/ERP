<script lang="ts">
	import AppSidebar from "$lib/components/app-sidebar.svelte";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import { Separator } from "$lib/components/ui/separator/index.js";
	import { Badge } from "$lib/components/ui/badge/index.js";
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
		<header class="flex h-16 shrink-0 items-center gap-2 border-b px-3">
			<Sidebar.Trigger />
			<Separator orientation="vertical" class="me-2 h-4" />
			<span class="font-semibold">Sede de Bebidas</span>
			{#if data.user}
				<div class="ms-auto flex items-center gap-2">
					<span class="text-sm font-medium">{data.user.username}</span>
					<Badge variant="secondary">{ROLE_LABELS[data.user.role] ?? data.user.role}</Badge>
				</div>
			{/if}
		</header>
		<div class="flex flex-1 flex-col gap-4 p-4">
			{@render children()}
		</div>
	</Sidebar.Inset>
</Sidebar.Provider>
