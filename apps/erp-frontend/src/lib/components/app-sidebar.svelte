<script lang="ts" module>
	// sample data
	const data = {
		navMain: [
			{
				title: 'Dashboard',
				url: '/',
				isActive: true,
				items: [
					{
						title: 'Resumen',
						url: '/'
					}
				]
			},
			{
				title: 'Clientes B2B',
				url: '/clientes',
				isActive: false,
				items: [
					{
						title: 'Listado de Clientes',
						url: '/clientes'
					},
					{
						title: 'Nuevo Cliente',
						url: '/clientes/nuevo'
					}
				]
			},
			{
				title: "Catálogo",
				url: "/catalogo/productos",
				items: [
					{
						title: "Productos",
						url: "/catalogo/productos",
					},
					{
						title: "Categorías",
						url: "/catalogo/categorias",
					},
					{
						title: "Ofertas",
						url: "/catalogo/ofertas",
					}
				],
			},
			{
				title: "Inventario",
				url: "/inventario",
				items: [
					{
						title: "Stock Actual",
						url: "/inventario",
					},
					{
						title: "Ajuste Manual",
						url: "/inventario/ajuste",
					},
					{
						title: "Movimientos",
						url: "/inventario/movimientos",
					},
					{
						title: "Compras",
						url: "/inventario/compras",
					},
					{
						title: "Valorizado",
						url: "/inventario/valorizado",
					}
				],
			},
			{
				title: "Ventas",
				url: "/ventas/pedidos",
				items: [
					{
						title: "Pedidos",
						url: "/ventas/pedidos",
					},
					{
						title: "Nuevo Pedido",
						url: "/ventas/pedidos/nuevo",
					}
				],
			},
			{
				title: "Logística",
				url: "/logistica",
				items: [
					{
						title: "Hojas de Ruta",
						url: "/logistica",
					},
				],
			},
			{
				title: "Gastos",
				url: "/gastos",
				items: [
					{
						title: "Gastos Operativos",
						url: "/gastos",
					},
					{
						title: "Pagos a empleados",
						url: "/gastos/empleados",
					},
				],
			},
			{
				title: "Usuarios",
				url: "/usuarios",
				items: [
					{
						title: "Listado",
						url: "/usuarios",
					},
				],
			},
			{
				title: "Reportes",
				url: "/reportes",
				items: [
					{
						title: "Resumen de Ventas",
						url: "/reportes",
					},
				],
			},
			{
				title: "Configuración",
				url: "/configuracion",
				items: [
					{
						title: "Ticket y Negocio",
						url: "/configuracion",
					},
				],
			}
		],
	};
</script>

<script lang="ts">
	import * as Sidebar from "$lib/components/ui/sidebar/index.js";
	import GalleryVerticalEndIcon from "@lucide/svelte/icons/gallery-vertical-end";
	import type { ComponentProps } from "svelte";
	let { ref = $bindable(null), role, ...restProps }: ComponentProps<typeof Sidebar.Root> & { role?: string } = $props();

	let navMain = $derived(
		data.navMain.map((item) => {
			if (item.title !== "Ventas") return item;
			return {
				...item,
				items: item.items.filter((sub) => sub.title !== "Nuevo Pedido" || role !== "ADMIN")
			};
		})
	);
</script>

<Sidebar.Root {...restProps} bind:ref>
	<Sidebar.Header>
		<Sidebar.Menu>
			<Sidebar.MenuItem>
				<Sidebar.MenuButton size="lg">
					{#snippet child({ props })}
						<a href="##" {...props}>
							<div
								class="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg"
							>
								<GalleryVerticalEndIcon class="size-4" />
							</div>
							<div class="flex flex-col gap-0.5 leading-none">
								<span class="font-medium">Documentation</span>
								<span class="">v1.0.0</span>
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
					<Sidebar.MenuItem>
						<Sidebar.MenuButton class="font-medium">
							{#snippet child({ props })}
								<a href={item.url} {...props}>
									{item.title}
								</a>
							{/snippet}
						</Sidebar.MenuButton>
						{#if item.items?.length}
							<Sidebar.MenuSub>
								{#each item.items as subItem (subItem.title)}
									<Sidebar.MenuSubItem>
										<Sidebar.MenuSubButton isActive={(subItem as any).isActive}>
											{#snippet child({ props })}
												<a href={subItem.url} {...props}>{subItem.title}</a>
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
