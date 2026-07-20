<script lang="ts">
	let { data } = $props();
</script>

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
