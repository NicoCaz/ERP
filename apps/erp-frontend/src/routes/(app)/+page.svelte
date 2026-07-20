<script lang="ts">
	import * as Breadcrumb from "$lib/components/ui/breadcrumb/index.js";
	import { Separator } from "$lib/components/ui/separator/index.js";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
</script>

<header class="flex h-16 shrink-0 items-center gap-2 border-b">
	<div class="flex items-center gap-2 px-3">
		<Sidebar.Trigger />
		<Separator orientation="vertical" class="me-2 h-4" />
		<Breadcrumb.Root>
			<Breadcrumb.List>
				<Breadcrumb.Item class="hidden md:block">
					<Breadcrumb.Link href="/">Sede de Bebidas</Breadcrumb.Link>
				</Breadcrumb.Item>
				<Breadcrumb.Separator class="hidden md:block" />
				<Breadcrumb.Item>
					<Breadcrumb.Page>Dashboard</Breadcrumb.Page>
				</Breadcrumb.Item>
			</Breadcrumb.List>
		</Breadcrumb.Root>
	</div>
</header>
<div class="flex flex-1 flex-col gap-4 p-4">
	<div class="grid auto-rows-min gap-4 md:grid-cols-3">
		<div class="bg-muted/50 aspect-video rounded-xl flex items-center justify-center font-bold text-xl">Ventas del Día</div>
		<div class="bg-muted/50 aspect-video rounded-xl flex items-center justify-center font-bold text-xl">Rutas Activas</div>
		<div class="bg-muted/50 aspect-video rounded-xl flex items-center justify-center font-bold text-xl">Cobranza</div>
	</div>
	<div class="bg-muted/50 min-h-screen flex-1 rounded-xl md:min-h-min p-4">
		<h2 class="text-2xl font-bold mb-4">Bienvenido al ERP</h2>
		<p class="text-muted-foreground">Utilizá el menú lateral para navegar por los módulos.</p>
	</div>
</div>
