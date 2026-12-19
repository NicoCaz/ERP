<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import MoneyInput from '$lib/components/caja/money-input.svelte';
	import { requestKeyFor, toCents, type RequestKey } from '$lib/checkout-guards';
	import type { ContainerKind, Debtor, DebtorAction } from '$lib/deudores';
	import { debtorService, containerStatus, type Register } from '$lib/services/deudores.service';
	import { formatMoney } from '$lib/format-price';

	let {
		action, register, client, initialName, saving = $bindable(), requestKey = $bindable(), onsaved, oncancel
	}: {
		action: Exclude<DebtorAction['action'], 'IMPORT'>;
		register?: Register;
		client?: Debtor;
		initialName: string;
		saving: boolean;
		requestKey: RequestKey | null;
		onsaved: (id: string, message: string) => void;
		oncancel: () => void;
	} = $props();

	const titles = $derived({
		CREATE: 'Nuevo cliente', CHARGE: 'Anotar deuda', ADJUST: 'Ajustar saldo',
		STATUS: 'Estado y vencimiento', CONTAINER: register ? 'Movimiento de envases' : 'Ajustar envases'
	});
	let form: HTMLFormElement;
	let error = $state('');
	let name = $state(untrack(() => initialName));
	let alias = $state('');
	let phone = $state('');
	let note = $state('');
	let amount = $state<number>();
	let dueDate = $state(untrack(() => action === 'STATUS' ? client?.dueDate ?? '' : ''));
	let uncollectible = $state(untrack(() => client?.uncollectible ?? false));
	let direction = $state(1);
	let kind = $state<ContainerKind>('BOTTLE');
	let label = $state('');
	let quantity = $state(1);
	const labels = $derived(client?.containers.filter(c => c.kind === kind) ?? []);
	const current = $derived(labels.find(c => c.label === label.trim())?.quantity ?? 0);
	const next = $derived(current + direction * quantity);
	const nextBalance = $derived((toCents(client?.balance ?? 0) + direction * toCents(Number(amount))) / 100);

	onMount(() => form.querySelector<HTMLElement>('input, select')?.focus());

	function payload() {
		if (action === 'CREATE') return { action, name: name.trim(), alias: alias.trim() || undefined, phone: phone.trim() || undefined };
		if (!client) throw new Error('Seleccione un cliente.');
		const common = { clientId: client.id, note: note.trim() };
		switch (action) {
			case 'CHARGE': return { ...common, action, amount: Number(amount), dueDate: dueDate || undefined };
			case 'ADJUST': return { ...common, action, amount: direction * Number(amount) };
			case 'STATUS': return { ...common, action, uncollectible, dueDate: dueDate || null };
			case 'CONTAINER': return { ...common, action, container: { kind, label: label.trim(), quantity: direction * quantity } };
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (saving) return;
		saving = true;
		error = '';
		try {
			const body = payload();
			requestKey = requestKeyFor(requestKey, { ...body, ...register });
			const result = await debtorService(register).save({ ...body, clientRequestId: requestKey.id });
			requestKey = null;
			onsaved(result.clientId, action === 'CREATE' ? 'Cliente creado.' : 'Movimiento registrado. El efectivo de caja no cambió.');
		} catch (err) {
			error = err instanceof Error ? err.message : 'No se pudo guardar el movimiento.';
		} finally {
			saving = false;
		}
	}
</script>

<form bind:this={form} onsubmit={submit} class="rounded-xl border bg-card p-4 text-sm">
	<h3 class="text-base font-semibold">{titles[action]}</h3>
	<p class="mt-1 mb-4 text-xs text-muted-foreground">
		{action === 'CREATE' ? 'Se creará una cuenta nueva. Verifique antes si el cliente ya existe.' : 'Este registro no modifica el efectivo de caja ni genera una venta.'}
	</p>
	<fieldset disabled={saving} class="grid min-w-0 gap-3 sm:grid-cols-2">
		{#if action === 'CREATE'}
			<label class="grid gap-1 sm:col-span-2">Nombre
				<Input required minlength={2} maxlength={80} bind:value={name} />
			</label>
			<label class="grid gap-1">Alias (opcional)<Input maxlength={40} bind:value={alias} /></label>
			<label class="grid gap-1">Teléfono (opcional)<Input type="tel" maxlength={30} bind:value={phone} /></label>
		{:else}
			{#if action === 'ADJUST' || action === 'CONTAINER'}
				<label class="grid gap-1">Operación
					<select bind:value={direction} class="h-9 rounded-lg border bg-background px-2">
						<option value={1}>{register ? 'Entregar al cliente (+)' : 'Sumar a la deuda (+)'}</option>
						<option value={-1}>{register ? 'Recibir devolución (−)' : 'Restar de la deuda (−)'}</option>
					</select>
				</label>
			{/if}
			{#if action === 'CONTAINER'}
				<label class="grid gap-1">Tipo
					<select bind:value={kind} onchange={() => label = ''} class="h-9 rounded-lg border bg-background px-2">
						<option value="BOTTLE">Botella</option>
						<option value="CRATE">Cajón</option>
					</select>
				</label>
				<label class="grid gap-1">Etiqueta
					<Input required maxlength={60} placeholder="Marca y capacidad" list="container-labels" autocomplete="off" bind:value={label} />
				</label>
				<datalist id="container-labels">
					{#each labels as item}<option value={item.label}></option>{/each}
				</datalist>
				<label class="grid gap-1">Cantidad
					<input required type="number" min="1" max="10000" step="1" class="h-8 rounded-lg border px-2" bind:value={quantity} />
				</label>
				{#if labels.length}
					<div class="flex flex-wrap gap-2 sm:col-span-2">
						{#each labels as item}
							<Button size="sm" variant="secondary" onclick={() => label = item.label}>{item.label} · {item.quantity}</Button>
						{/each}
					</div>
				{/if}
				{#if label.trim() && quantity > 0}
					<p class="rounded-lg bg-muted p-2 sm:col-span-2">
						{label.trim()} · {current} → <strong>{containerStatus(next)}</strong>
					</p>
				{/if}
			{:else if action === 'STATUS'}
				<label class="flex items-center gap-2">
					<input type="checkbox" bind:checked={uncollectible} /> Incobrable
				</label>
			{:else}
				<label class="grid gap-1" for="account-amount">Importe
					<MoneyInput id="account-amount" min="0.01" required bind:value={amount} class="h-9" />
				</label>
			{/if}
			{#if action === 'CHARGE' || action === 'STATUS'}
				<label class="grid gap-1">Vencimiento {action === 'CHARGE' && client?.dueDate ? '(vacío conserva el actual)' : '(opcional)'}
					<Input type="date" bind:value={dueDate} class="h-9" />
				</label>
			{/if}
			{#if amount && amount > 0}
				<p class="rounded-lg bg-muted p-2 sm:col-span-2">Nuevo saldo · <strong>{nextBalance < 0 ? 'A favor' : 'Debe'} {formatMoney(Math.abs(nextBalance))}</strong></p>
			{/if}
			<label class="grid gap-1 sm:col-span-2">{action === 'CHARGE' ? 'Concepto de la deuda' : 'Motivo del movimiento'}
				<Input required minlength={3} maxlength={500} bind:value={note} placeholder="Mínimo 3 caracteres" />
			</label>
		{/if}
		{#if error}<p role="alert" class="text-red-700 sm:col-span-2">{error}</p>{/if}
		<div class="flex flex-wrap justify-end gap-2 sm:col-span-2">
			<Button variant="outline" onclick={oncancel}>Cancelar</Button>
			<Button type="submit" disabled={saving}>{saving ? 'Guardando…' : action === 'CREATE' ? 'Crear cliente' : 'Confirmar registro'}</Button>
		</div>
	</fieldset>
</form>
