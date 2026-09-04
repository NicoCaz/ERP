<script lang="ts">
	import { DropdownMenu } from "bits-ui";
	import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
	import LogOutIcon from "@lucide/svelte/icons/log-out";
	import SettingsIcon from "@lucide/svelte/icons/settings";
	import { cn } from "$lib/utils.js";

	type UserInfo = { username?: string | null; role?: string | null };

	let { user, roleLabel }: { user?: UserInfo | null; roleLabel?: string } = $props();

	const initials = $derived(initialsFrom(user?.username));

	const itemClass =
		"data-highlighted:bg-accent data-highlighted:text-accent-foreground flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm outline-none select-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground sm:min-h-9";

	function initialsFrom(name?: string | null): string {
		if (!name || typeof name !== "string") return "?";
		const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
		const first = parts[0];
		const second = parts[1];
		if (first && second) {
			return `${first[0]}${second[0]}`.toUpperCase();
		}
		return (first?.[0] ?? "?").toUpperCase();
	}
</script>

<DropdownMenu.Root>
	<DropdownMenu.Trigger
		class={cn(
			"hover:bg-muted aria-expanded:bg-muted focus-visible:border-ring focus-visible:ring-ring/50 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-transparent py-1 ps-1 pe-2 transition-colors duration-200 outline-none select-none focus-visible:ring-3",
			"sm:min-h-10"
		)}
		aria-label="Menú de cuenta, {user?.username ?? 'Usuario'}, {roleLabel ?? ''}"
	>
		<span
			class="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tracking-wide"
			aria-hidden="true"
		>
			{initials}
		</span>
		<span class="hidden min-w-0 flex-col items-start text-start sm:flex">
			<span class="text-foreground max-w-36 truncate text-sm leading-tight font-medium">
				{user?.username ?? 'Usuario'}
			</span>
			<span class="text-muted-foreground max-w-36 truncate text-xs leading-tight">
				{roleLabel ?? ''}
			</span>
		</span>
		<ChevronDownIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			align="end"
			sideOffset={8}
			class="bg-popover text-popover-foreground data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 z-50 min-w-56 rounded-lg border p-1 shadow-md outline-none motion-reduce:animate-none"
		>
			<DropdownMenu.Group>
				<DropdownMenu.GroupHeading class="flex flex-col gap-0.5 px-2 py-2">
					<span class="text-foreground truncate text-sm font-medium">{user?.username ?? 'Usuario'}</span>
					<span class="text-muted-foreground text-xs">{roleLabel ?? ''}</span>
				</DropdownMenu.GroupHeading>
			</DropdownMenu.Group>
			<DropdownMenu.Separator class="bg-border -mx-1 my-1 h-px" />
			<DropdownMenu.Item>
				{#snippet child({ props })}
					<a href="/configuracion" {...props} class={itemClass}>
						<SettingsIcon />
						Configuración
					</a>
				{/snippet}
			</DropdownMenu.Item>
			<DropdownMenu.Item>
				{#snippet child({ props })}
					<a href="/logout" {...props} class={cn(itemClass, "text-destructive [&_svg]:text-destructive")}>
						<LogOutIcon />
						Cerrar sesión
					</a>
				{/snippet}
			</DropdownMenu.Item>
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
