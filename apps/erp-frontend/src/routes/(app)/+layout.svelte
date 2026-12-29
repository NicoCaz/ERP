<script lang="ts">
	import { page } from "$app/state";
	import { isUuid } from "$lib/checkout-guards";
	import AppSidebar from "$lib/components/app-sidebar.svelte";
	import NavUser from "$lib/components/nav-user.svelte";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import * as Breadcrumb from "$lib/components/ui/breadcrumb/index.js";
	import { Button } from "$lib/components/ui/button/index.js";
	import { Separator } from "$lib/components/ui/separator/index.js";
	import StoreIcon from "@lucide/svelte/icons/store";
	import SparklesIcon from "@lucide/svelte/icons/sparkles";
	import { ROLE_LABELS } from "$lib/labels";

	let { children, data } = $props();

	const ROUTE_TITLES: Record<string, string> = {
		"clientes": "Clientes",
		"catalogo": "Productos y precios",
		"productos": "Productos",
		"categorias": "Categorías",
		"ofertas": "Ofertas",
		"inventario": "Stock",
		"ajuste": "Roturas y ajustes",
		"movimientos": "Movimientos",
		"compras": "Compras",
		"valorizado": "Stock valorizado",
		"reposicion": "Qué reponer",
		"ventas": "Ventas",
		"pedidos": "Pedidos",
		"resumen": "Cierre diario",
		"nuevo": "Nuevo",
		"nueva": "Nueva",
		"logistica": "Repartos",
		"hojas": "Hojas de Ruta",
		"gastos": "Gastos",
		"empleados": "Pagos a empleados",
		"usuarios": "Usuarios",
		"reportes": "Reportes",
		"inteligencia": "Inteligencia Comercial",
		"configuracion": "Configuración",
		"asistente": "Asistente IA"
	};

	type Crumb = { label: string; href?: string; isCurrent: boolean };

	const breadcrumbs = $derived.by((): Crumb[] => {
		const pathname = page.url.pathname;
		if (pathname === "/") {
			return [{ label: "Inicio", isCurrent: true }];
		}

		const parts = pathname.split("/").filter(Boolean);
		const crumbs: Crumb[] = [{ label: "Inicio", href: "/", isCurrent: false }];

		let accumulated = "";
		for (let i = 0; i < parts.length; i++) {
			const part = parts[i];
			accumulated += `/${part}`;
			const isLast = i === parts.length - 1;

			let label = isUuid(part) ? "Detalle" : ROUTE_TITLES[part.toLowerCase()];
			if (!label) {
				label = decodeURIComponent(part).replace(/-/g, " ");
				label = label.charAt(0).toUpperCase() + label.slice(1);
			}

			let linkHref = accumulated;
			if (part === "catalogo") linkHref = "/catalogo/productos";
			if (part === "ventas") linkHref = "/ventas/pedidos";
			if (part === "hojas") linkHref = "/logistica";

			crumbs.push({
				label,
				href: isLast ? undefined : linkHref,
				isCurrent: isLast
			});
		}

		return crumbs;
	});
</script>

<Sidebar.Provider>
	<AppSidebar role={data.user?.role} />
	<Sidebar.Inset>
		<header class="bg-background sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4 transition-[width,height] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none print:hidden">
			<div class="flex items-center gap-2 overflow-hidden">
				<Sidebar.Trigger class="-ml-1 size-9 cursor-pointer" />
				<Separator orientation="vertical" class="mr-2 h-4" />
				<Breadcrumb.Root>
					<Breadcrumb.List class="text-sm font-medium">
						{#each breadcrumbs as crumb, i (i)}
							{#if i > 0}
								<Breadcrumb.Separator class="max-sm:hidden" />
							{/if}
							<!-- Phones only fit the current page; the back button covers the rest. -->
							<Breadcrumb.Item class={i < breadcrumbs.length - 1 ? "max-sm:hidden" : ""}>
								{#if crumb.isCurrent}
									<Breadcrumb.Page class="font-semibold text-foreground truncate max-w-44 sm:max-w-none">
										{crumb.label}
									</Breadcrumb.Page>
								{:else}
									<Breadcrumb.Link
										href={crumb.href}
										class="text-muted-foreground hover:text-foreground transition-colors truncate max-w-28 sm:max-w-none"
									>
										{crumb.label}
									</Breadcrumb.Link>
								{/if}
							</Breadcrumb.Item>
						{/each}
					</Breadcrumb.List>
				</Breadcrumb.Root>
			</div>

			<div class="flex items-center gap-2 shrink-0">
				<Button
					variant="outline"
					size="sm"
					href="/asistente"
					class="h-9 items-center gap-1.5 px-2.5 text-xs font-medium border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 hover:text-primary transition-colors"
					title="Asistente IA"
				>
					<SparklesIcon class="size-3.5 text-primary" />
					<span class="hidden md:inline">Asistente IA</span>
				</Button>


				<Button
					variant="outline"
					size="sm"
					href="/caja"
					class="hidden h-9 items-center gap-1.5 px-3 text-xs font-medium sm:inline-flex border-border/80 hover:bg-accent hover:text-accent-foreground"
				>
					<StoreIcon class="size-3.5 text-muted-foreground" />
					<span>Punto de Venta</span>
				</Button>

				{#if data.user}
					<NavUser
						user={data.user}
						roleLabel={ROLE_LABELS[data.user.role] ?? data.user.role}
					/>
				{/if}
			</div>
		</header>
		{@const isAsistente = page.url.pathname === '/asistente'}
		<div class="flex flex-1 flex-col min-h-0 print:p-0 {isAsistente ? 'p-2 sm:p-4 h-[calc(100dvh-3.5rem)] overflow-hidden' : 'gap-4 p-4'}">
			{@render children()}
		</div>
	</Sidebar.Inset>
</Sidebar.Provider>

<style>
	@media print {
		:global([data-slot='sidebar']),
		:global(aside),
		:global([data-sidebar]) {
			display: none !important;
		}
	}
</style>

