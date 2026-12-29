<script lang="ts">
	import { tick } from 'svelte';
	import BookUser from '@lucide/svelte/icons/book-user';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Search from '@lucide/svelte/icons/search';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Printer from '@lucide/svelte/icons/printer';
	import Receipt from '@lucide/svelte/icons/receipt';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import CajaTicket from '$lib/components/caja/caja-ticket.svelte';
	import DebtCollection from '$lib/components/caja/debt-collection.svelte';
	import AccountForm from './account-form.svelte';
	import type { RequestKey } from '$lib/checkout-guards';
	import { docNumber } from '$lib/day-report';
	import {
		debtorEventTitle,
		type Debtor,
		type DebtorDetail,
		type DebtorOrder,
		type ContainerBalance,
		type DebtorAction
	} from '$lib/deudores';
	import { formatDate, formatDateTime, formatMoney } from '$lib/format-price';
	import { todayInArgentina } from '$lib/pos-invoicing';
	import { debtorService, accountGroups, containerStatus, isOverdue, type Register } from '$lib/services/deudores.service';

	let {
		register,
		revision = 0,
		initialSelected = '',
		onviewticket,
		saving = $bindable(false),
		requestKey = $bindable(null),
		collectionKey = $bindable(null)
	}: {
		register?: Register;
		revision?: number;
		initialSelected?: string;
		onviewticket?: (order: DebtorOrder, autoPrint: boolean, clientId: string) => void;
		saving?: boolean;
		requestKey?: RequestKey | null;
		collectionKey?: RequestKey | null;
	} = $props();

	let query = $state('');
	let clients = $state<Debtor[]>([]);
	let selected = $state('');
	let detail = $state<DebtorDetail | null>(null);
	let activeTicket = $state<DebtorOrder | null>(null);
	let filter = $state('');

	let appliedInitial = '';
	$effect.pre(() => {
		if (initialSelected && initialSelected !== appliedInitial) {
			appliedInitial = initialSelected;
			selected = initialSelected;
		}
	});
	let loading = $state(true);
	let error = $state('');
	let confirmation = $state('');
	let refresh = $state(0);
	let collecting = $state(false);
	let action = $state<Exclude<DebtorAction['action'], 'IMPORT'> | null>(null);
	let search: HTMLInputElement | null = $state(null);
	let heading: HTMLHeadingElement | undefined = $state();
	const service = $derived(debtorService(register));
	let today = $state(todayInArgentina());
	const groups = $derived(accountGroups(clients, today));
	const visible = $derived(groups.find(g => g.title === filter)?.clients ?? clients);

	$effect(() => {
		revision;
		refresh;
		const id = selected;
		const term = query.trim();
		const api = service;
		loading = true;
		today = todayInArgentina();
		error = '';
		let active = true;
		const timer = setTimeout(async () => {
			try {
				if (id) {
					const data = await api.detail(id);
					if (active) detail = data;
				} else {
					const data = await api.search(term);
					if (active) clients = data;
				}
			} catch (err) {
				if (active) error = err instanceof Error ? err.message : 'No se pudo cargar la información.';
			} finally {
				if (active) loading = false;
			}
		}, id || !term ? 0 : 200);
		return () => { active = false; clearTimeout(timer); };
	});

	async function showAccount(id = '', message = '') {
		action = null;
		activeTicket = null;
		detail = null;
		selected = id;
		confirmation = message;
		refresh++;
		await tick();
		if (id) heading?.focus();
		else search?.focus();
	}

	async function openTicket(order: DebtorOrder, autoPrint: boolean) {
		if (onviewticket && detail) {
			onviewticket(order, autoPrint, detail.client.id);
			return;
		}
		activeTicket = order;
		if (autoPrint) {
			await tick();
			window.print();
		}
	}

	function containerText(item: ContainerBalance) {
		return (item.kind === 'BOTTLE' ? 'Botella' : 'Cajón') + ' · ' + item.label;
	}
</script>

{#snippet status(client: Debtor)}
	{#if client.uncollectible}
		<span class="rounded bg-rose-50 px-2 py-1 text-xs font-medium text-rose-800">Incobrable</span>
	{/if}
	{#if client.dueDate}
		{@const overdue = isOverdue(client, today)}
		<span class={overdue ? 'text-xs font-semibold text-amber-800' : 'text-xs text-muted-foreground'}>
			{overdue ? 'Venció' : 'Vencimiento'} {formatDate(client.dueDate, 'UTC')}
		</span>
	{/if}
{/snippet}

{#snippet balance(value: number)}
	<span class="tabular-nums {value < 0 ? 'text-emerald-700' : ''}">
		{value > 0 ? 'Debe' : value < 0 ? 'A favor' : 'Saldo'} {formatMoney(Math.abs(value))}
	</span>
{/snippet}

{#snippet loadState()}
	{#if loading}
		<p role="status" class="py-8 text-center text-sm text-muted-foreground">Cargando cuentas…</p>
	{:else if error}
		<div role="alert" class="flex items-center justify-between gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
			{error} <Button variant="outline" onclick={() => refresh++}>Reintentar</Button>
		</div>
	{/if}
{/snippet}

<svelte:window onkeydown={(e) => {
	if (activeTicket && e.key === 'Escape') {
		e.preventDefault();
		activeTicket = null;
	}
}} />

<div class="space-y-4 text-sm">
	{#if activeTicket && detail}
		<div class="mx-auto max-w-sm space-y-3 print:m-0 print:max-w-none print:space-y-0">
			<div class="flex flex-wrap items-center justify-between gap-2 print:hidden">
				<Button variant="ghost" size="sm" onclick={() => activeTicket = null}>
					<ArrowLeft /> Volver a la cuenta
				</Button>
				<div class="flex flex-wrap gap-2">
					<Button size="sm" onclick={() => window.print()}>
						<Printer /> Imprimir ticket
					</Button>
					{#if !register}
						<Button variant="outline" size="sm" href="/ventas/pedidos/{activeTicket.id}">
							<ExternalLink /> Ver pedido
						</Button>
					{/if}
				</div>
			</div>
			<CajaTicket
				settings={detail.settings}
				label={activeTicket.channel === 'DISTRIBUIDORA' ? 'Pedido' : 'Ticket'}
				doc={activeTicket}
			>
				{#if activeTicket.payments.some((p) => p.method === 'ACCOUNT' || Number(p.surcharge) > 0)}
					<div class="mt-1 flex justify-between text-sm font-bold">
						<span>TOTAL COBRADO</span>
						<span>{formatMoney(activeTicket.payments.reduce((s, p) => p.method === 'ACCOUNT' ? s : s + Number(p.amount), 0))}</span>
					</div>
				{/if}
				{#if activeTicket.invoice?.status === 'ISSUED'}
					<div class="mt-4 border-t border-dashed pt-2 text-center text-[10px] text-gray-500">
						<p class="font-bold text-gray-700">Factura C {docNumber(activeTicket.invoice)}</p>
						<p>CAE {activeTicket.invoice.cae}</p>
						{#if activeTicket.invoice.isMock}
							<p class="mt-1 font-bold text-amber-600">COMPROBANTE SIMULADO — SIN VALIDEZ FISCAL</p>
						{/if}
					</div>
				{:else if activeTicket.invoice}
					<p class="mt-4 text-center text-[10px] font-bold text-red-600">
						Comprobante pendiente — no se pudo emitir
					</p>
				{:else}
					<p class="mt-4 text-center text-[10px] text-gray-400">Documento no fiscal</p>
				{/if}
				{#if detail.settings.ticketFooter}
					<p class="mt-1 text-center text-[10px] text-gray-400">{detail.settings.ticketFooter}</p>
				{/if}
			</CajaTicket>
		</div>
	{:else if selected || action === 'CREATE'}
		<Button variant="ghost" disabled={saving} onclick={() => showAccount()}><ArrowLeft /> Volver al listado</Button>
		{#if confirmation && !action && !collecting}<p role="status" class="rounded-lg bg-emerald-50 p-3 font-medium text-emerald-800">{confirmation}</p>{/if}
		{#if selected}
			<h2 tabindex="-1" bind:this={heading} class="sr-only">Detalle de la cuenta</h2>
			{@render loadState()}
		{/if}
		{#if detail && !loading && !error}
			{@const client = detail.client}
			<section class="space-y-3 rounded-xl border bg-card p-4">
				<div class="flex flex-wrap items-start justify-between gap-3">
					<div class="min-w-0">
						<h3 class="text-lg font-bold wrap-anywhere">{client.name}</h3>
						<p class="text-muted-foreground">{[client.alias, client.phone].filter(Boolean).join(' · ')}</p>
					</div>
					<div class="flex flex-col gap-1 sm:items-end">
						<strong class="text-xl">{@render balance(client.balance)}</strong>
						{@render status(client)}
					</div>
				</div>
				{#if client.containers.length}
					<div class="flex flex-wrap gap-2 border-t pt-3">
						{#each client.containers as item}
							<span class="rounded-md bg-muted px-2 py-1 text-xs">
								{containerText(item)} <strong>{containerStatus(item.quantity)}</strong>
							</span>
						{/each}
					</div>
				{/if}
				{#if !action}
					<div class="flex flex-wrap gap-2">
						{#if register && client.balance > 0}
							<Button class="bg-emerald-700 text-white hover:bg-emerald-800" onclick={() => collecting = true}>Cobrar en efectivo</Button>
						{/if}
						<Button variant="outline" onclick={() => action = 'CHARGE'}>Anotar deuda</Button>
						<Button variant="outline" onclick={() => action = 'CONTAINER'}>{register ? 'Entregar / recibir envases' : 'Ajustar envases'}</Button>
						{#if !register}
							<Button variant="outline" onclick={() => action = 'ADJUST'}>Ajustar saldo</Button>
							<Button variant="outline" onclick={() => action = 'STATUS'}>Estado y vencimiento</Button>
						{/if}
					</div>
				{/if}
			</section>
			{#if collecting && register}
				<DebtCollection {...register} selected={client} bind:requestKey={collectionKey}
					onclose={() => { collecting = false; showAccount(client.id); }} />
			{/if}
		{/if}

		{#if action && (action === 'CREATE' || (detail && !loading && !error))}
			<AccountForm {action} {register} client={detail?.client} initialName={query.trim()}
				bind:saving bind:requestKey onsaved={showAccount}
				oncancel={() => { if (selected) action = null; else showAccount(); }} />
		{:else if detail && !loading && !error}
			<h3 class="font-semibold">Historial de movimientos</h3>
			<ul class="divide-y rounded-xl border bg-card">
				{#each detail.history as event (event.id)}
					{@const order = event.order}
					{@const partialCharge = order && Math.abs(Math.abs(event.amount) - Number(order.total)) > 0.01}
					<li class="space-y-2 p-3">
						<div class="flex flex-wrap justify-between gap-2">
							<div class="min-w-0">
								<p class="flex flex-wrap items-center gap-1.5 font-medium wrap-anywhere">
									<span>{debtorEventTitle(event)}</span>
									{#if order?.status === 'CANCELLED'}
										<span class="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-800">Anulado</span>
									{/if}
								</p>
								<p class="text-xs text-muted-foreground">
									{formatDateTime(event.createdAt)}{event.operator ? ' · ' + event.operator : ''}{event.cajaNumber ? ' · Caja ' + event.cajaNumber : ''}{partialCharge ? ' · Total ticket ' + formatMoney(order.total) : ''}
								</p>
							</div>
							<div class="text-right font-semibold tabular-nums">
								{#if event.amount}
									<p class={event.amount < 0 ? 'text-emerald-700' : ''}>{event.amount > 0 ? '+' : '−'}{formatMoney(Math.abs(event.amount))}</p>
								{/if}
								{#if event.container}
									<p>{containerText(event.container)} {event.container.quantity > 0 ? '+' : ''}{event.container.quantity}</p>
								{/if}
							</div>
						</div>
						{#if order}
							{#if order.items.length > 0}
								<ul class="space-y-0.5 border-t border-dashed pt-2 text-xs text-muted-foreground">
									{#each order.items as item (item.id)}
										<li class="flex justify-between gap-3">
											<span class="min-w-0 wrap-anywhere">
												<span class="font-medium text-foreground">{item.quantity}×</span>
												{item.description || item.product?.name || 'Producto'}
											</span>
											<span class="shrink-0 tabular-nums">{formatMoney(item.subtotal)}</span>
										</li>
									{/each}
								</ul>
							{/if}
							<div class="flex flex-wrap items-center gap-2 pt-0.5">
								<Button variant="outline" size="xs" onclick={() => openTicket(order, false)}>
									<Receipt /> Ver ticket
								</Button>
								<Button variant="outline" size="xs" onclick={() => openTicket(order, true)}>
									<Printer /> Reimprimir
								</Button>
								{#if !register}
									<Button variant="ghost" size="xs" href="/ventas/pedidos/{order.id}">
										<ExternalLink /> Ver pedido
									</Button>
								{/if}
							</div>
						{/if}
					</li>
				{:else}
					<li class="p-5 text-center text-muted-foreground">Sin movimientos.</li>
				{/each}
			</ul>
		{/if}
	{:else}
		<div class="flex flex-wrap gap-2">
			<div class="relative min-w-48 flex-1">
				<Search class="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
				<Input type="search" aria-label="Buscar por nombre o alias" placeholder="Buscar por nombre o alias"
					class="h-9 pl-9" maxlength={80} autocomplete="off" bind:ref={search} bind:value={query}
					oninput={() => filter = ''} />
			</div>
			<Button size="lg" onclick={() => action = 'CREATE'}><UserPlus /> Nuevo cliente</Button>
		</div>
		{@render loadState()}
		{#if !loading && !error}
			{#if !register}
				<div class="grid grid-cols-2 gap-3 md:grid-cols-4">
					{#each groups as group}
						<button aria-pressed={filter === group.title} onclick={() => filter = filter === group.title ? '' : group.title}
							class="rounded-xl border bg-card p-3 text-left shadow-xs hover:bg-muted aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary">
							<span class="flex flex-wrap items-center justify-between gap-1 text-muted-foreground">{group.title} <span class="rounded-md bg-muted px-2 py-0.5 text-xs font-medium">{group.clients.length}</span></span>
							<strong class="mt-1 block text-lg tabular-nums wrap-anywhere">{formatMoney(group.total)}</strong>
						</button>
					{/each}
				</div>
				<p class="text-xs text-muted-foreground">Las vencidas están incluidas en «Por cobrar». Las incobrables se muestran aparte.{query.trim() ? ' Totales de los resultados visibles.' : ''}</p>
			{/if}
			{#if query.trim() && clients.length >= 50}
				<p class="text-xs text-amber-800">Se muestran hasta 50 coincidencias. Precise la búsqueda para ver otros clientes.</p>
			{/if}
			<div class="flex items-center justify-between">
				<span class="font-medium">{filter || (query.trim() ? 'Resultados' : 'Cuentas con saldo, envases o estado')} · {visible.length}</span>
				{#if filter}<Button variant="link" onclick={() => filter = ''}>Quitar filtro</Button>{/if}
			</div>
			<div class="divide-y overflow-y-auto rounded-xl border bg-card {register ? 'max-h-[52vh]' : ''}">
				{#each visible as client (client.id)}
					<button class="flex w-full items-center gap-3 p-3 text-left hover:bg-muted focus-visible:outline-offset-[-3px]" onclick={() => showAccount(client.id)}>
						<BookUser class="hidden size-5 shrink-0 text-muted-foreground sm:block" />
						<span class="min-w-0 flex-1 wrap-anywhere">
							<strong>{client.name}</strong>
							{#if client.alias}<span class="text-muted-foreground"> · {client.alias}</span>{/if}
							{#each client.containers as item}
								<span class="block text-xs text-muted-foreground">{containerText(item)} · {containerStatus(item.quantity)}</span>
							{/each}
						</span>
						<span class="flex flex-col items-end gap-1 font-semibold">
							{@render balance(client.balance)}
							{@render status(client)}
						</span>
						<ChevronRight class="size-4 shrink-0 text-muted-foreground" />
					</button>
				{:else}
					<p class="p-6 text-center text-muted-foreground">{query.trim() || filter ? 'Sin resultados para esta búsqueda.' : 'Sin cuentas pendientes. Busque un cliente por nombre o alias.'}</p>
				{/each}
			</div>
		{/if}
	{/if}
</div>
