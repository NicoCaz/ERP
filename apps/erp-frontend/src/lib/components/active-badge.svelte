<script lang="ts">
	import { Badge } from "$lib/components/ui/badge/index.js";

	let { active, labels = ["Activo", "Inactivo"] }: { active: boolean; labels?: [string, string] } = $props();
</script>

<Badge variant={active ? "default" : "secondary"} class={active ? "bg-green-600 hover:bg-green-700" : ""}>
	{labels[active ? 0 : 1]}
</Badge>
