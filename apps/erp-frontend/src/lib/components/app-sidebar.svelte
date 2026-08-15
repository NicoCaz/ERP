<script lang="ts" module>
	type NavLeaf = { title: string; url: string };
	type NavGroup = { title: string; url: string; items: NavLeaf[] };

	const NAV: NavGroup[] = [
		{
			title: "Dashboard",
			url: "/",
			items: [{ title: "Resumen", url: "/" }]
		},
		{
			title: "Clientes B2B",
			url: "/clientes",
			items: [
				{ title: "Listado de Clientes", url: "/clientes" },
				{ title: "Nuevo Cliente", url: "/clientes/nuevo" }
			]
		},
		{
			title: "Catálogo",
			url: "/catalogo/productos",
			items: [
				{ title: "Productos", url: "/catalogo/productos" },
				{ title: "Categorías", url: "/catalogo/categorias" },
				{ title: "Ofertas", url: "/catalogo/ofertas" }
			]
		},
		{
			title: "Inventario",
			url: "/inventario",
			items: [
				{ title: "Stock Actual", url: "/inventario" },
				{ title: "Ajuste Manual", url: "/inventario/ajuste" },
				{ title: "Movimientos", url: "/inventario/movimientos" },
				{ title: "Compras", url: "/inventario/compras" },
				{ title: "Valorizado", url: "/inventario/valorizado" }
			]
		},
		{
			title: "Ventas",
			url: "/ventas/pedidos",
			items: [
				{ title: "Pedidos", url: "/ventas/pedidos" },
				{ title: "Nuevo Pedido", url: "/ventas/pedidos/nuevo" }
			]
		},
		{
			title: "Logística",
			url: "/logistica",
			items: [{ title: "Hojas de Ruta", url: "/logistica" }]
		},
		{
			title: "Gastos",
			url: "/gastos",
			items: [
				{ title: "Gastos Operativos", url: "/gastos" },
				{ title: "Pagos a empleados", url: "/gastos/empleados" }
			]
		},
		{
			title: "Usuarios",
			url: "/usuarios",
			items: [{ title: "Listado", url: "/usuarios" }]
		},
		{
			title: "Reportes",
			url: "/reportes",
			items: [{ title: "Resumen de Ventas", url: "/reportes" }]
		},
		{
			title: "Configuración",
			url: "/configuracion",
			items: [{ title: "Ticket y Negocio", url: "/configuracion" }]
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
</script>

<script lang="ts">
	import { page } from "$app/state";
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import { cn } from "$lib/utils.js";
	import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
	import WarehouseIcon from "@lucide/svelte/icons/warehouse";
	import type { ComponentProps } from "svelte";

	let {
		ref = $bindable(null),
		role,
		...restProps
	}: ComponentProps<typeof Sidebar.Root> & { role?: string } = $props();

	let navMain = $derived(
		NAV.map((item) => {
			if (item.title !== "Ventas") return item;
			return {
				...item,
				items: item.items.filter((sub) => sub.title !== "Nuevo Pedido" || role !== "ADMIN")
			};
		})
	);

	let pathname = $derived(page.url.pathname);
	let activeUrl = $derived.by(() => {
		const urls = navMain.flatMap((group) => {
			if (group.items.length <= 1) return [group.url];
			return group.items.map((leaf) => leaf.url);
		});
		return longestMatch(pathname, urls);
	});

	function isLeaf(group: NavGroup): boolean {
		return group.items.length <= 1;
	}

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
								class="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg"
							>
								<WarehouseIcon class="size-4" />
							</div>
							<div class="flex flex-col gap-0.5 leading-none">
								<span class="font-medium">Sede de Bebidas</span>
								<span class="text-muted-foreground">Admin</span>
							</div>
						</a>
					{/snippet}
				</Sidebar.MenuButton>
			</Sidebar.MenuItem>
		</Sidebar.Menu>
	</Sidebar.Header>
	<Sidebar.Content>
		<Sidebar.Group>
			<Sidebar.Menu>
				{#each navMain as item (item.title)}
					{@const open = groupOwnsActive(item)}
					<Sidebar.MenuItem>
						<Sidebar.MenuButton isActive={open} class="cursor-pointer">
							{#snippet child({ props })}
								<a
									href={item.url}
									{...props}
									aria-current={isLeaf(item) && open ? "page" : undefined}
									aria-expanded={!isLeaf(item) ? open : undefined}
								>
									{item.title}
									{#if !isLeaf(item)}
										<ChevronDownIcon
											class={cn(
												"text-muted-foreground ms-auto size-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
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
													{subItem.title}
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
		</Sidebar.Group>
	</Sidebar.Content>
	<Sidebar.Rail />
</Sidebar.Root>
