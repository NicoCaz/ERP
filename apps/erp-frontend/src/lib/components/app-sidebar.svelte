<script lang="ts" module>
	import LayoutDashboardIcon from "@lucide/svelte/icons/layout-dashboard";
	import UsersIcon from "@lucide/svelte/icons/users";
	import PackageIcon from "@lucide/svelte/icons/package";
	import BoxesIcon from "@lucide/svelte/icons/boxes";
	import ShoppingCartIcon from "@lucide/svelte/icons/shopping-cart";
	import TruckIcon from "@lucide/svelte/icons/truck";
	import ReceiptIcon from "@lucide/svelte/icons/receipt";
	import UserCogIcon from "@lucide/svelte/icons/user-cog";
	import ChartColumnIcon from "@lucide/svelte/icons/chart-column";
	import SettingsIcon from "@lucide/svelte/icons/settings";
	import SparklesIcon from "@lucide/svelte/icons/sparkles";

	type NavLeaf = { title: string; url: string };
	type NavGroup = {
		title: string;
		url: string;
		icon: any;
		items: NavLeaf[];
	};
	type NavSection = {
		label: string;
		groups: NavGroup[];
	};

	const SECTIONS: NavSection[] = [
		{
			label: "Principal",
			groups: [
				{
					title: "Dashboard",
					url: "/",
					icon: LayoutDashboardIcon,
					items: [{ title: "Resumen", url: "/" }]
				},
				{
					title: "Asistente IA",
					url: "/asistente",
					icon: SparklesIcon,
					items: [{ title: "Chat & Consultas", url: "/asistente" }]
				}
			]
		},
		{
			label: "Operaciones",
			groups: [
				{
					title: "Ventas",
					url: "/ventas/pedidos",
					icon: ShoppingCartIcon,
					items: [
						{ title: "Pedidos", url: "/ventas/pedidos" },
						{ title: "Nuevo Pedido", url: "/ventas/pedidos/nuevo" }
					]
				},
				{
					title: "Clientes B2B",
					url: "/clientes",
					icon: UsersIcon,
					items: [
						{ title: "Listado de Clientes", url: "/clientes" },
						{ title: "Nuevo Cliente", url: "/clientes/nuevo" }
					]
				},
				{
					title: "Logística",
					url: "/logistica",
					icon: TruckIcon,
					items: [{ title: "Hojas de Ruta", url: "/logistica" }]
				}
			]
		},
		{
			label: "Gestión & Stock",
			groups: [
				{
					title: "Catálogo",
					url: "/catalogo/productos",
					icon: PackageIcon,
					items: [
						{ title: "Productos", url: "/catalogo/productos" },
						{ title: "Categorías", url: "/catalogo/categorias" },
						{ title: "Ofertas", url: "/catalogo/ofertas" }
					]
				},
				{
					title: "Inventario",
					url: "/inventario",
					icon: BoxesIcon,
					items: [
						{ title: "Stock Actual", url: "/inventario" },
						{ title: "Ajuste Manual", url: "/inventario/ajuste" },
						{ title: "Movimientos", url: "/inventario/movimientos" },
						{ title: "Compras", url: "/inventario/compras" },
						{ title: "Valorizado", url: "/inventario/valorizado" }
					]
				},
				{
					title: "Gastos",
					url: "/gastos",
					icon: ReceiptIcon,
					items: [
						{ title: "Gastos Operativos", url: "/gastos" },
						{ title: "Pagos a empleados", url: "/gastos/empleados" }
					]
				}
			]
		},
		{
			label: "Administración",
			groups: [
				{
					title: "Reportes",
					url: "/reportes",
					icon: ChartColumnIcon,
					items: [{ title: "Resumen de Ventas", url: "/reportes" }]
				},
				{
					title: "Usuarios",
					url: "/usuarios",
					icon: UserCogIcon,
					items: [{ title: "Listado", url: "/usuarios" }]
				},
				{
					title: "Configuración",
					url: "/configuracion",
					icon: SettingsIcon,
					items: [{ title: "Ticket y Negocio", url: "/configuracion" }]
				}
			]
		}
	];

	function pathMatches(pathname: string, url: string): boolean {
		if (url === "/") return pathname === "/";
		return pathname === url || pathname.startsWith(`${url}/`);
	}

	function longestMatch(pathname: string, urls: string[]): string | null {
		let best: string | null = null;
		for (const url of urls) {
			if (!pathMatches(pathname, url)) continue;
			if (best === null || url.length > best.length) best = url;
		}
		return best;
	}

	function isLeaf(group: NavGroup): boolean {
		return group.items.length <= 1;
	}
</script>

<script lang="ts">
	import { page } from "$app/state";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import { cn } from "$lib/utils.js";
	import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
	import WarehouseIcon from "@lucide/svelte/icons/warehouse";
	import StoreIcon from "@lucide/svelte/icons/store";
	import type { ComponentProps } from "svelte";

	let {
		ref = $bindable(null),
		role,
		...restProps
	}: ComponentProps<typeof Sidebar.Root> & { role?: string } = $props();

	let sections = $derived(
		SECTIONS.map((sec) => ({
			...sec,
			groups: sec.groups.map((item) => {
				if (item.title !== "Ventas") return item;
				return {
					...item,
					items: item.items.filter((sub) => sub.title !== "Nuevo Pedido" || role !== "ADMIN")
				};
			})
		}))
	);

	let allGroups = $derived(sections.flatMap((s) => s.groups));

	let pathname = $derived(page.url.pathname);
	let activeUrl = $derived.by(() => {
		const urls = allGroups.flatMap((group) => {
			if (group.items.length <= 1) return [group.url];
			return group.items.map((leaf) => leaf.url);
		});
		return longestMatch(pathname, urls);
	});

	function groupOwnsActive(group: NavGroup): boolean {
		if (!activeUrl) return false;
		if (isLeaf(group)) return group.url === activeUrl;
		return group.items.some((leaf) => leaf.url === activeUrl);
	}
</script>

<Sidebar.Root {...restProps} bind:ref>
	<Sidebar.Header>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg">
					{#snippet child({ props })}
						<a href="/" {...props}>
							<div
								class="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg shadow-sm"
							>
								<WarehouseIcon class="size-4" />
							</div>
							<div class="flex flex-col gap-0.5 leading-none">
								<span class="font-semibold text-sm">Sede de Bebidas</span>
								<span class="text-xs text-muted-foreground">Panel Central</span>
							</div>
						</a>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Header>

	<Sidebar.Content>
		{#each sections as section (section.label)}
			<Sidebar.Group>
				<Sidebar.GroupLabel class="text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/60">
					{section.label}
				</Sidebar.GroupLabel>
				<Sidebar.GroupContent>
					<Sidebar.Menu>
						{#each section.groups as item (item.title)}
							{@const open = groupOwnsActive(item)}
							{@const Icon = item.icon}
							<Sidebar.MenuItem>
								<Sidebar.MenuButton
									isActive={open}
									tooltipContent={item.title}
									class="cursor-pointer font-medium"
								>
									{#snippet child({ props })}
										<a
											href={item.url}
											{...props}
											aria-current={isLeaf(item) && open ? "page" : undefined}
											aria-expanded={!isLeaf(item) ? open : undefined}
										>
											<Icon class="size-4 shrink-0 text-sidebar-foreground/70" />
											<span class="truncate">{item.title}</span>
											{#if !isLeaf(item)}
												<ChevronDownIcon
													class={cn(
														"text-sidebar-foreground/50 ms-auto size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
														open && "rotate-180"
													)}
												/>
											{/if}
										</a>
									{/snippet}
								</Sidebar.MenuButton>
								{#if !isLeaf(item) && open}
									<Sidebar.MenuSub>
										{#each item.items as subItem (subItem.title)}
											<Sidebar.MenuSubItem>
												<Sidebar.MenuSubButton
													isActive={subItem.url === activeUrl}
													class="cursor-pointer"
												>
													{#snippet child({ props })}
														<a
															href={subItem.url}
															{...props}
															aria-current={subItem.url === activeUrl ? "page" : undefined}
														>
															<span>{subItem.title}</span>
														</a>
													{/snippet}
												</Sidebar.MenuSubButton>
											</Sidebar.MenuSubItem>
										{/each}
									</Sidebar.MenuSub>
								{/if}
							</Sidebar.MenuItem>
						{/each}
					</Sidebar.Menu>
				</Sidebar.GroupContent>
			</Sidebar.Group>
		{/each}
	</Sidebar.Content>

	<Sidebar.Footer>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton
					size="lg"
					class="border border-sidebar-border/70 bg-sidebar-accent/30 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-all duration-200"
				>
					{#snippet child({ props })}
						<a href="/caja" {...props} class="flex items-center gap-3">
							<div class="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
								<StoreIcon class="size-4" />
							</div>
							<div class="flex flex-col text-left leading-none">
								<span class="text-xs font-semibold text-sidebar-foreground">Punto de Venta</span>
								<span class="text-[11px] text-muted-foreground">Ir a Caja / POS</span>
							</div>
						</a>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Footer>

	<Sidebar.Rail />
</Sidebar.Root>
