<script lang="ts">
	import * as Breadcrumb from "$lib/components/ui/breadcrumb/index.js";
	import { Separator } from "$lib/components/ui/separator/index.js";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";

	let { data } = $props();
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
		<div class="bg-card border rounded-xl p-6 flex flex-col justify-between h-32 shadow-sm">
			<span class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Ventas del Día</span>
			<span class="text-3xl font-extrabold text-primary">
				${data.todaySalesTotal.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
			</span>
		</div>
		<div class="bg-card border rounded-xl p-6 flex flex-col justify-between h-32 shadow-sm">
			<span class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Pedidos del Día</span>
			<span class="text-3xl font-extrabold text-primary">
				{data.activeOrdersCount}
			</span>
		</div>
		<div class="bg-card border rounded-xl p-6 flex flex-col justify-between h-32 shadow-sm">
			<span class="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Cobranza del Día</span>
			<span class="text-3xl font-extrabold text-primary">
				${data.todayPaymentsTotal.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
			</span>
		</div>
	</div>
	<div class="bg-muted/50 min-h-screen flex-1 rounded-xl md:min-h-min p-4">
		<h2 class="text-2xl font-bold mb-4">Bienvenido al ERP</h2>
		<p class="text-muted-foreground">Utilizá el menú lateral para navegar por los módulos.</p>
	</div>
</div>
