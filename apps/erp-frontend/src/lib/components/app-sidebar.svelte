<script lang="ts" module>
	import HouseIcon from "@lucide/svelte/icons/house";
	import StoreIcon from "@lucide/svelte/icons/store";
	import UsersIcon from "@lucide/svelte/icons/users";
	import PackageIcon from "@lucide/svelte/icons/package";
	import PackagePlusIcon from "@lucide/svelte/icons/package-plus";
	import BadgePercentIcon from "@lucide/svelte/icons/badge-percent";
	import BoxesIcon from "@lucide/svelte/icons/boxes";
	import ClipboardListIcon from "@lucide/svelte/icons/clipboard-list";
	import ListChecksIcon from "@lucide/svelte/icons/list-checks";
	import ShoppingCartIcon from "@lucide/svelte/icons/shopping-cart";
	import TruckIcon from "@lucide/svelte/icons/truck";
	import BookUserIcon from "@lucide/svelte/icons/book-user";
	import CalculatorIcon from "@lucide/svelte/icons/calculator";
	import ReceiptIcon from "@lucide/svelte/icons/receipt";
	import HandCoinsIcon from "@lucide/svelte/icons/hand-coins";
	import ChartColumnIcon from "@lucide/svelte/icons/chart-column";
	import TrendingUpIcon from "@lucide/svelte/icons/trending-up";
	import EllipsisIcon from "@lucide/svelte/icons/ellipsis";

	// What is used every day is one tap away; the rest is under MORE. Creating things
	// (order, client, product, offer) starts from the button of each list.
	const SECTIONS = [
		{
			label: "",
			items: [
				{ title: "Inicio", url: "/", icon: HouseIcon },
				{ title: "Abrir caja", url: "/caja", icon: StoreIcon }
			]
		},
		{
			label: "Ventas",
			items: [
				{ title: "Ventas y pedidos", url: "/ventas/pedidos", icon: ShoppingCartIcon },
				{ title: "Repartos", url: "/logistica", icon: TruckIcon },
				{ title: "Clientes", url: "/clientes", icon: UsersIcon },
				{ title: "Deudores", url: "/deudores", icon: BookUserIcon }
			]
		},
		{
			label: "Mercadería",
			items: [
				{ title: "Productos y precios", url: "/catalogo/productos", icon: PackageIcon },
				{ title: "Ofertas", url: "/catalogo/ofertas", icon: BadgePercentIcon },
				{ title: "Compras", url: "/inventario/compras", icon: PackagePlusIcon },
				{ title: "Stock", url: "/inventario", icon: BoxesIcon },
				{ title: "Contar stock", url: "/inventario/conteo", icon: ClipboardListIcon },
				{ title: "Qué reponer", url: "/inventario/reposicion", icon: ListChecksIcon }
			]
		},
		{
			label: "Plata",
			items: [
				{ title: "Cierre diario", url: "/ventas/resumen", icon: CalculatorIcon },
				{ title: "Gastos", url: "/gastos", icon: ReceiptIcon },
				{ title: "Pagos a empleados", url: "/gastos/empleados", icon: HandCoinsIcon },
				{ title: "Reportes", url: "/reportes", icon: ChartColumnIcon },
				{ title: "Inteligencia comercial", url: "/reportes/inteligencia", icon: TrendingUpIcon }
			]
		}
	];

	const MORE = [
		{ title: "Categorías", url: "/catalogo/categorias" },
		{ title: "Roturas y ajustes", url: "/inventario/ajuste" },
		{ title: "Movimientos de stock", url: "/inventario/movimientos" },
		{ title: "Stock valorizado", url: "/inventario/valorizado" },
		{ title: "Usuarios", url: "/usuarios" },
		{ title: "Configuración", url: "/configuracion" }
	];

	const URLS = [...SECTIONS.flatMap((s) => s.items), ...MORE].map((i) => i.url);

	/** The most specific entry that contains the page: /inventario/compras/nuevo is Compras, not Stock. */
	const activeEntry = (pathname: string) =>
		URLS.filter((url) => pathname === url || (url !== "/" && pathname.startsWith(`${url}/`))).sort((a, b) => b.length - a.length)[0];
</script>

<script lang="ts">
	import { afterNavigate } from "$app/navigation";
	import { page } from "$app/state";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import { cn } from "$lib/utils.js";
	import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
	import { ROLE_LABELS } from "$lib/labels.js";
	import type { ComponentProps } from "svelte";

	let {
		ref = $bindable(null),
		role,
		...restProps
	}: ComponentProps<typeof Sidebar.Root> & { role?: string } = $props();

	const sidebar = Sidebar.useSidebar();
	const activeUrl = $derived(activeEntry(page.url.pathname));

	// Follows the page until the user toggles it.
	let moreOpen = $derived(MORE.some((i) => i.url === activeUrl));

	function toggleMore() {
		// Collapsed to icons there is no room for the list: expand the bar and show it.
		if (sidebar.state === "collapsed" && !sidebar.isMobile) {
			sidebar.setOpen(true);
			moreOpen = true;
		} else moreOpen = !moreOpen;
	}

	// On a phone the menu covers the page: without this it stayed on top of the screen just opened.
	afterNavigate(() => sidebar.setOpenMobile(false));
</script>

<Sidebar.Root {...restProps} bind:ref collapsible="icon">
	<Sidebar.Header class="pb-2">
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg" class="h-12 hover:bg-sidebar-accent/80 transition-colors">
					{#snippet child({ props })}
						<a href="/" {...props} class="flex items-center gap-2.5">
							<div
								class="bg-neutral-900 text-white flex aspect-square size-8 items-center justify-center rounded-lg shadow-xs font-bold text-xs shrink-0 tracking-tight"
							>
								SB
							</div>
							<div class="flex flex-col text-left leading-tight truncate">
								<span class="font-semibold text-sm text-foreground truncate">Sede de Bebidas</span>
								<span class="text-[11px] text-muted-foreground truncate">
									{role ? (ROLE_LABELS[role] ?? role) : "Panel Central"}
								</span>
							</div>
						</a>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Header>

	<Sidebar.Content>
		{#each SECTIONS as section (section.label)}
			<Sidebar.Group class="py-1">
				{#if section.label}<Sidebar.GroupLabel>{section.label}</Sidebar.GroupLabel>{/if}
				<Sidebar.GroupContent>
					<Sidebar.Menu>
						{#each section.items as item (item.url)}
							{@const isActive = item.url === activeUrl}
							{@const Icon = item.icon}
							<Sidebar.MenuItem>
								<Sidebar.MenuButton {isActive} title={item.title} class="font-medium max-md:h-9">
									{#snippet child({ props })}
										<a href={item.url} {...props} aria-current={isActive ? "page" : undefined}>
											<Icon class={cn("size-4 shrink-0", !isActive && "text-sidebar-foreground/60")} />
											<span class="truncate">{item.title}</span>
										</a>
									{/snippet}
								</Sidebar.MenuButton>
							</Sidebar.MenuItem>
						{/each}
					</Sidebar.Menu>
				</Sidebar.GroupContent>
			</Sidebar.Group>
		{/each}

		<Sidebar.Group class="py-1">
			<Sidebar.Menu>
				<Sidebar.MenuItem>
					<Sidebar.MenuButton onclick={toggleMore} aria-expanded={moreOpen} title="Más opciones" class="cursor-pointer font-medium max-md:h-9">
						<EllipsisIcon class="size-4 shrink-0 text-sidebar-foreground/60" />
						<span class="truncate">Más opciones</span>
						<ChevronDownIcon class={cn("ml-auto size-4 text-sidebar-foreground/50 transition-transform motion-reduce:transition-none", moreOpen && "rotate-180")} />
					</Sidebar.MenuButton>
					{#if moreOpen}
						<Sidebar.MenuSub>
							{#each MORE as item (item.url)}
								{@const isActive = item.url === activeUrl}
								<Sidebar.MenuSubItem>
									<Sidebar.MenuSubButton href={item.url} {isActive} aria-current={isActive ? "page" : undefined} class="max-md:h-9">
										<span class="truncate">{item.title}</span>
									</Sidebar.MenuSubButton>
								</Sidebar.MenuSubItem>
							{/each}
						</Sidebar.MenuSub>
					{/if}
				</Sidebar.MenuItem>
			</Sidebar.Menu>
		</Sidebar.Group>
	</Sidebar.Content>

	<Sidebar.Rail />
</Sidebar.Root>
