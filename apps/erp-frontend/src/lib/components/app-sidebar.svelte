<script lang="ts" module>
	import LayoutDashboardIcon from "@lucide/svelte/icons/layout-dashboard";
	import UsersIcon from "@lucide/svelte/icons/users";
	import PackageIcon from "@lucide/svelte/icons/package";
	import BoxesIcon from "@lucide/svelte/icons/boxes";
	import ShoppingCartIcon from "@lucide/svelte/icons/shopping-cart";
	import TruckIcon from "@lucide/svelte/icons/truck";
	import BookUserIcon from "@lucide/svelte/icons/book-user";
	import CalculatorIcon from "@lucide/svelte/icons/calculator";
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
		/** Sin items (o con uno solo) el grupo es un link directo. */
		items?: NavLeaf[];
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
					icon: LayoutDashboardIcon
				},
				{
					title: "Asistente IA",
					url: "/asistente",
					icon: SparklesIcon
				}
			]
		},
		{
			label: "Ventas & Logística",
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
					title: "Repartos",
					url: "/logistica",
					icon: TruckIcon
				},
				{
					title: "Clientes",
					url: "/clientes",
					icon: UsersIcon,
					items: [
						{ title: "Listado de Clientes", url: "/clientes" },
						{ title: "Nuevo Cliente", url: "/clientes/nuevo" }
					]
				}
			]
		},
		{
			label: "Inventario & Catálogo",
			groups: [
				{
					title: "Productos",
					url: "/catalogo/productos",
					icon: PackageIcon,
					items: [
						{ title: "Listado de Productos", url: "/catalogo/productos" },
						{ title: "Categorías", url: "/catalogo/categorias" },
						{ title: "Ofertas y Promos", url: "/catalogo/ofertas" }
					]
				},
				{
					title: "Control de Stock",
					url: "/inventario",
					icon: BoxesIcon,
					items: [
						{ title: "Stock Actual", url: "/inventario" },
						{ title: "Ingreso de Mercadería", url: "/inventario/compras" },
						{ title: "Ajuste Manual", url: "/inventario/ajuste" },
						{ title: "Movimientos", url: "/inventario/movimientos" },
						{ title: "Stock Valorizado", url: "/inventario/valorizado" },
						{ title: "Reposición", url: "/inventario/reposicion" }
					]
				}
			]
		},
		{
			label: "Finanzas & Caja",
			groups: [
				{
					title: "Deudores",
					url: "/deudores",
					icon: BookUserIcon
				},
				{
					title: "Cierre Diario",
					url: "/ventas/resumen",
					icon: CalculatorIcon
				},
				{
					title: "Gastos",
					url: "/gastos",
					icon: ReceiptIcon,
					items: [
						{ title: "Gastos Operativos", url: "/gastos" },
						{ title: "Pagos a Empleados", url: "/gastos/empleados" }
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
					items: [
						{ title: "Ventas y Cajas", url: "/reportes" },
						{ title: "Inteligencia Comercial", url: "/reportes/inteligencia" }
					]
				},
				{
					title: "Usuarios",
					url: "/usuarios",
					icon: UserCogIcon
				},
				{
					title: "Configuración",
					url: "/configuracion",
					icon: SettingsIcon
				}
			]
		}
	];

	function pathMatches(pathname: string, url: string): boolean {
		if (url === "/") return pathname === "/";
		return pathname === url || pathname.startsWith(`${url}/`);
	}

	function isLeaf(group: NavGroup): boolean {
		return (group.items?.length ?? 0) <= 1;
	}
</script>

<script lang="ts">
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

	let sections = $derived(
		SECTIONS.map((sec) => ({
			...sec,
			groups: sec.groups.map((item) => {
				if (item.title !== "Ventas") return item;
				return {
					...item,
					items: item.items?.filter((sub) => sub.title !== "Nuevo Pedido" || role !== "ADMIN")
				};
			})
		}))
	);

	let allGroups = $derived(sections.flatMap((s) => s.groups));

	let pathname = $derived(page.url.pathname);
	let activeUrl = $derived.by(() => {
		const urls = allGroups.flatMap((group) =>
			isLeaf(group) ? [group.url] : group.items!.map((leaf) => leaf.url)
		);
		return urls.filter((url) => pathMatches(pathname, url)).sort((a, b) => b.length - a.length)[0] ?? null;
	});

	function groupOwnsActive(group: NavGroup): boolean {
		if (!activeUrl) return false;
		if (isLeaf(group)) return group.url === activeUrl;
		return group.items!.some((leaf) => leaf.url === activeUrl);
	}

	let manualToggled = $state<Record<string, boolean>>({});

	function isGroupOpen(group: NavGroup): boolean {
		if (manualToggled[group.title] !== undefined) {
			return manualToggled[group.title];
		}
		return groupOwnsActive(group);
	}

	function toggleGroup(title: string, e: MouseEvent) {
		e.preventDefault();
		e.stopPropagation();
		const targetGroup = allGroups.find((g) => g.title === title);
		const current = targetGroup ? isGroupOpen(targetGroup) : false;
		manualToggled[title] = !current;
	}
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
		{#each sections as section (section.label)}
			<Sidebar.Group class="py-1.5">
				<Sidebar.GroupLabel class="text-[11px] font-semibold tracking-wider text-sidebar-foreground/50 px-2 mb-0.5 uppercase">
					{section.label}
				</Sidebar.GroupLabel>
				<Sidebar.GroupContent>
					<Sidebar.Menu>
						{#each section.groups as item (item.title)}
							{@const isLeafItem = isLeaf(item)}
							{@const isActive = isLeafItem ? item.url === activeUrl : item.url === activeUrl}
							{@const open = isGroupOpen(item)}
							{@const Icon = item.icon}
							<Sidebar.MenuItem>
								{#if isLeafItem}
									<Sidebar.MenuButton
										isActive={isActive}
										class="cursor-pointer font-medium"
									>
										{#snippet child({ props })}
											<a
												href={item.url}
												{...props}
												aria-current={isActive ? "page" : undefined}
											>
												<Icon class={cn("size-4 shrink-0 transition-colors", isActive ? "text-foreground" : "text-sidebar-foreground/60 group-hover/menu-button:text-foreground")} />
												<span class="truncate">{item.title}</span>
											</a>
										{/snippet}
									</Sidebar.MenuButton>
								{:else}
									<div class="flex items-center">
										<Sidebar.MenuButton
											isActive={isActive}
											class="cursor-pointer font-medium flex-1"
										>
											{#snippet child({ props })}
												<a
													href={item.url}
													{...props}
													aria-current={isActive ? "page" : undefined}
												>
													<Icon class={cn("size-4 shrink-0 transition-colors", groupOwnsActive(item) ? "text-foreground" : "text-sidebar-foreground/60 group-hover/menu-button:text-foreground")} />
													<span class="truncate">{item.title}</span>
												</a>
											{/snippet}
										</Sidebar.MenuButton>
										<button
											type="button"
											onclick={(e) => toggleGroup(item.title, e)}
											aria-expanded={open}
											aria-label="Desplegar {item.title}"
											class="ms-1 flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-foreground transition-colors group-data-[collapsible=icon]:hidden cursor-pointer"
										>
											<ChevronDownIcon
												class={cn(
													"size-4 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
													open && "rotate-180"
												)}
											/>
										</button>
									</div>

									<!-- Acordeón CSS Fluido -->
									<div inert={!open}
										class={cn(
											"grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
											open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0 pointer-events-none"
										)}
									>
										<div class="overflow-hidden">
											<Sidebar.MenuSub>
												{#each item.items! as subItem (subItem.title)}
													{@const isSubActive = subItem.url === activeUrl}
													<Sidebar.MenuSubItem>
														<Sidebar.MenuSubButton
															isActive={isSubActive}
															class="cursor-pointer"
														>
															{#snippet child({ props })}
																<a
																	href={subItem.url}
																	{...props}
																	aria-current={isSubActive ? "page" : undefined}
																>
																	<span class={cn("size-1.5 rounded-full shrink-0 transition-colors", isSubActive ? "bg-foreground" : "bg-transparent")}></span>
																	<span class="truncate">{subItem.title}</span>
																</a>
															{/snippet}
														</Sidebar.MenuSubButton>
													</Sidebar.MenuSubItem>
												{/each}
											</Sidebar.MenuSub>
										</div>
									</div>
								{/if}
							</Sidebar.MenuItem>
						{/each}
					</Sidebar.Menu>
				</Sidebar.GroupContent>
			</Sidebar.Group>
		{/each}
		<a href="/caja" class="mx-2 rounded-md p-3 text-sm font-medium hover:bg-sidebar-accent md:hidden">Abrir caja</a>
	</Sidebar.Content>

	<Sidebar.Rail />
</Sidebar.Root>
