<script lang="ts">
	import { renderSafeMarkdown } from '$lib/safe-markdown';
	import BotIcon from '@lucide/svelte/icons/bot';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import SendIcon from '@lucide/svelte/icons/arrow-up';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import CheckIcon from '@lucide/svelte/icons/check';
	import WrenchIcon from '@lucide/svelte/icons/wrench';
	import DollarSignIcon from '@lucide/svelte/icons/dollar-sign';
	import ShoppingCartIcon from '@lucide/svelte/icons/shopping-cart';
	import AlertTriangleIcon from '@lucide/svelte/icons/triangle-alert';
	import TruckIcon from '@lucide/svelte/icons/truck';
	import UsersIcon from '@lucide/svelte/icons/users';
	import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
	import Building2Icon from '@lucide/svelte/icons/building-2';
	import MicIcon from '@lucide/svelte/icons/mic';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import VolumeXIcon from '@lucide/svelte/icons/volume-x';
	import SquareIcon from '@lucide/svelte/icons/square';
	import XIcon from '@lucide/svelte/icons/x';
	import {
		VoiceAssistant,
		isSpeechRecognitionSupported,
		type VoiceAssistantStatus
	} from '$lib/voice/voice-assistant.svelte';
	import { onDestroy } from 'svelte';

	type ToolCall = {
		id: string;
		type: 'function';
		function: { name: string; arguments: string };
	};

	type Msg =
		| { role: 'user'; content: string }
		| { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
		| { role: 'tool'; tool_call_id: string; content: string };

	let messages = $state<Msg[]>([]);
	let input = $state('');
	let currentAbort: AbortController | undefined;
	let loading = $state(false);
	let waiting = $state(false);
	let error = $state<string | null>(null);

	let isMicAvailable = $state(false);

	const assistant = new VoiceAssistant({
		onSendMessage: async (spokenText) => {
			const reply = await send(spokenText);
			return reply || undefined;
		},
		onTranscriptChange: (text) => {
			input = text;
		}
	});

	const STATUS_STYLE: Record<VoiceAssistantStatus, { dot: string; mic: string }> = {
		listening: {
			dot: 'bg-red-500',
			mic: 'bg-red-500 text-white shadow-xs ring-2 ring-red-400 ring-offset-1 animate-pulse'
		},
		speaking: {
			dot: 'bg-emerald-500',
			mic: 'bg-emerald-500 text-white shadow-xs ring-2 ring-emerald-400 ring-offset-1 animate-pulse'
		},
		processing: { dot: 'bg-purple-500', mic: 'bg-purple-500 text-white animate-spin' },
		idle: {
			dot: 'bg-purple-500',
			mic: 'border border-border/80 bg-background text-muted-foreground hover:text-foreground hover:bg-muted/60'
		}
	};

	$effect(() => {
		isMicAvailable = isSpeechRecognitionSupported();
	});

	onDestroy(() => {
		currentAbort?.abort();
		assistant.cancelListening();
	});

	let scrollContainer = $state<HTMLDivElement | null>(null);
	let textareaEl = $state<HTMLTextAreaElement | null>(null);

	const QUICK_ACTIONS = [
		{
			title: 'Cómo viene el día',
			prompt: '¿Cómo vienen las ventas de hoy y cuánto se cobró?',
			icon: DollarSignIcon,
			color: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20'
		},
		{
			title: 'Qué me conviene comprar',
			prompt: '¿Qué productos me conviene comprar y cuántas unidades?',
			icon: ShoppingCartIcon,
			color: 'text-amber-500 bg-amber-500/10 border-amber-500/20'
		},
		{
			title: 'Qué falta entregar',
			prompt: '¿Qué pedidos faltan entregar o confirmar y qué presupuestos quedaron abiertos?',
			icon: TruckIcon,
			color: 'text-cyan-500 bg-cyan-500/10 border-cyan-500/20'
		},
		{
			title: 'Quién me debe',
			prompt: '¿Quiénes son los clientes que más me deben?',
			icon: UsersIcon,
			color: 'text-blue-500 bg-blue-500/10 border-blue-500/20'
		},
		{
			title: 'Lo más vendido del mes',
			prompt: '¿Cuáles son los productos más vendidos este mes y qué margen dejan?',
			icon: TrendingUpIcon,
			color: 'text-purple-500 bg-purple-500/10 border-purple-500/20'
		},
		{
			title: 'Resumen del negocio',
			prompt: 'Haceme un resumen de cómo está el negocio hoy.',
			icon: Building2Icon,
			color: 'text-slate-500 bg-slate-500/10 border-slate-500/20'
		}
	];

	function scrollToBottom() {
		if (scrollContainer) {
			scrollContainer.scrollTo({
				top: scrollContainer.scrollHeight,
				behavior: 'smooth'
			});
		}
	}

	$effect(() => {
		if (messages.length || waiting) {
			setTimeout(scrollToBottom, 50);
		}
	});

	function chatBody(history: Msg[]) {
		const payload = history.flatMap((message) => {
			if (message.role === 'tool' || !message.content?.trim()) return [];
			const { role, content } = message;
			return [{ role, content: role === 'assistant' ? content.slice(0, 4000) : content }];
		}).slice(-30);

		const encoder = new TextEncoder();
		let body = JSON.stringify({ messages: payload });
		while (encoder.encode(body).length > 65536) {
			if (payload.length <= 1) throw new Error('El mensaje es demasiado largo.');
			payload.shift();
			body = JSON.stringify({ messages: payload });
		}
		return body;
	}

	async function send(overrideText?: string): Promise<string> {
		const text = (overrideText !== undefined ? overrideText : input).trim();
		if (!text || loading) return '';
		if (text.length > 4000) {
			error = 'El mensaje supera el máximo de 4000 caracteres.';
			return '';
		}

		error = null;
		assistant.error = null;
		const draft = overrideText ?? input;
		const previous = messages;
		const controller = new AbortController();
		currentAbort = controller;
		let receivedText = false;
		input = '';

		const newHistory: Msg[] = [...messages, { role: 'user', content: text }];
		messages = newHistory;

		loading = true;
		waiting = true;

		let workingHistory = [...newHistory];
		let currentAssistantText = '';
		let assistantOpen = false;

		try {
			const res = await fetch('/api/chat', {
				method: 'POST',
				signal: controller.signal,
				headers: { 'Content-Type': 'application/json' },
				body: chatBody(newHistory)
			});

			if (!res.ok || !res.body) {
				throw new Error(`Error en el servidor (${res.status})`);
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let buffer = '';

			while (true) {
				const { done, value } = await reader.read();
				if (done) break;

				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';

				for (const line of lines) {
					if (!line.trim()) continue;
					const event = JSON.parse(line);
					waiting = false;

					if (event.type === 'delta') {
						currentAssistantText += event.text;
						if (event.text) receivedText = true;
						const assistantMsg: Msg = { role: 'assistant', content: currentAssistantText };
						workingHistory = assistantOpen
							? [...workingHistory.slice(0, -1), assistantMsg]
							: [...workingHistory, assistantMsg];
						assistantOpen = true;
						messages = workingHistory;
					} else if (event.type === 'tool_start') {
						const toolMsg: Msg = {
							role: 'assistant',
							content: currentAssistantText || null,
							tool_calls: [
								{
									id: event.id,
									type: 'function',
									function: { name: event.name, arguments: JSON.stringify(event.args) }
								}
							]
						};
						workingHistory = assistantOpen
							? [...workingHistory.slice(0, -1), toolMsg]
							: [...workingHistory, toolMsg];
						assistantOpen = false;
						currentAssistantText = '';
						messages = workingHistory;
					} else if (event.type === 'tool_result') {
						workingHistory = [
							...workingHistory,
							{
								role: 'tool',
								tool_call_id: event.id,
								content: event.content
							}
						];
						messages = workingHistory;
					} else if (event.type === 'done') {
						return currentAssistantText;
					} else if (event.type === 'error') {
						throw new Error(event.error);
					}
				}
			}
			if (!receivedText) throw new Error('La respuesta se interrumpió.');
		} catch (err: any) {
			if (!receivedText) {
				messages = previous;
				if (!input) input = draft;
			}
			if (!controller.signal.aborted) error = err?.message || 'No se pudo conectar con el servidor de IA.';
		} finally {
			currentAbort = undefined;
			loading = false;
			waiting = false;
		}

		return currentAssistantText;
	}

	function resetChat() {
		messages = [];
		error = null;
		input = '';
		if (assistant.status !== 'idle') {
			assistant.cancelListening();
		}
		textareaEl?.focus();
	}
</script>

<div class="flex flex-1 flex-col h-full min-h-0 rounded-none sm:rounded-xl border-0 sm:border bg-card shadow-none sm:shadow-sm overflow-hidden">
	<!-- Header del Asistente -->
	<header class="flex items-center justify-between border-b bg-card px-3 py-2 sm:px-4 sm:py-3 shrink-0">
		<div class="flex items-center gap-2 sm:gap-2.5">
			<div class="flex size-8 sm:size-9 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
				<SparklesIcon class="size-4 sm:size-5" />
			</div>
			<div class="min-w-0">
				<div class="flex items-center gap-2">
					<h2 class="text-xs sm:text-sm font-semibold tracking-tight text-foreground truncate">Asistente IA</h2>
					<span class="rounded-full bg-emerald-500/10 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
						Online
					</span>
				</div>
				<p class="text-[10px] sm:text-xs text-muted-foreground truncate">Consultas en tiempo real para Sede de Bebidas</p>
			</div>
		</div>

		<div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
			<button
				type="button"
				onclick={() => (assistant.isMuted = !assistant.isMuted)}
				aria-label={assistant.isMuted ? 'Activar voz' : 'Silenciar voz'}
				title={assistant.isMuted ? 'Activar voz del asistente' : 'Silenciar voz del asistente'}
				class="flex size-8 items-center justify-center rounded-lg text-xs transition-colors cursor-pointer {assistant.isMuted ? 'text-muted-foreground hover:bg-muted' : 'text-primary bg-primary/10'}"
			>
				{#if assistant.isMuted}
					<VolumeXIcon class="size-3.5 sm:size-4" />
				{:else}
					<Volume2Icon class="size-3.5 sm:size-4" />
				{/if}
			</button>

			{#if messages.length > 0}
				<button
					type="button"
					aria-label="Reiniciar conversación"
					onclick={resetChat}
					disabled={loading}
					class="flex items-center gap-1 rounded-lg border border-border/70 px-2 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors disabled:opacity-50 cursor-pointer"
					title="Reiniciar conversación"
				>
					<RotateCcwIcon class="size-3.5" />
					<span class="hidden sm:inline">Nueva consulta</span>
				</button>
			{/if}
		</div>
	</header>

	<!-- Contenedor principal de mensajes -->
	<div
		bind:this={scrollContainer}
		role="log"
		aria-live="polite"
		aria-busy={loading}
		class="flex-1 min-h-0 space-y-3 sm:space-y-4 overflow-y-auto p-3 sm:p-5"
	>
		{#if messages.length === 0}
			<!-- Estado inicial con bienvenida y chips rápidos -->
			<div class="mx-auto max-w-2xl py-2 sm:py-6 space-y-4 sm:space-y-6">
				<div class="rounded-xl sm:rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:p-6 text-center">
					<div class="mx-auto mb-2 sm:mb-3 flex size-10 sm:size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
						<BotIcon class="size-5 sm:size-6" />
					</div>
					<h3 class="text-base sm:text-lg font-bold text-foreground">¿En qué puedo ayudarte hoy?</h3>
					<p class="mt-1 text-xs text-muted-foreground sm:text-sm max-w-lg mx-auto">
						Preguntame por ventas, compras, stock, pedidos, presupuestos, deudas o gastos.
					</p>
				</div>

				<!-- Acciones Rápidas -->
				<div class="space-y-2">
					<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
						Consultas frecuentes
					</span>
					<div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
						{#each QUICK_ACTIONS as action}
							{@const ActionIcon = action.icon}
							<button
								type="button"
								onclick={() => send(action.prompt)}
								class="flex items-center gap-2.5 sm:gap-3 rounded-xl border p-2.5 sm:p-3.5 text-left transition-all hover:border-primary/50 hover:bg-accent/50 hover:shadow-xs group cursor-pointer"
							>
								<div class="flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-lg border {action.color}">
									<ActionIcon class="size-4 sm:size-4.5" />
								</div>
								<div class="min-w-0 flex-1">
									<p class="text-xs font-semibold text-foreground group-hover:text-primary transition-colors truncate">
										{action.title}
									</p>
									<p class="text-[11px] text-muted-foreground truncate">
										{action.prompt}
									</p>
								</div>
							</button>
						{/each}
					</div>
				</div>
			</div>
		{/if}

		<!-- Feed de Mensajes -->
		{#each messages as msg, i (i)}
			{#if msg.role === 'user'}
				<div class="flex justify-end">
					<div class="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-xs bg-primary px-3.5 py-2 sm:px-4 sm:py-2.5 text-xs sm:text-sm font-medium text-primary-foreground shadow-xs">
						{msg.content}
					</div>
				</div>
			{:else if msg.role === 'assistant'}
				{#if msg.content}
					<div class="flex items-start gap-2 sm:gap-3">
						<div class="flex size-7 sm:size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary mt-0.5">
							<BotIcon class="size-4 sm:size-4.5" />
						</div>
						<div class="ai-prose max-w-[92%] sm:max-w-[85%] rounded-2xl rounded-tl-xs border bg-card p-3 sm:p-4 text-xs sm:text-sm leading-relaxed shadow-xs text-foreground overflow-x-auto break-words">
							{@html renderSafeMarkdown(msg.content)}
						</div>
					</div>
				{/if}

				{#if msg.tool_calls && msg.tool_calls.length > 0}
					{#each msg.tool_calls as tc (tc.id)}
						<div class="flex items-center gap-2 pl-9 sm:pl-11 text-xs text-muted-foreground">
							<div class="flex items-center gap-1.5 rounded-md border border-border/80 bg-muted/60 px-2.5 py-1 font-mono text-[11px]">
								<WrenchIcon class="size-3 text-primary animate-pulse" />
								<span class="truncate">Consultando el sistema...</span>
							</div>
						</div>
					{/each}
				{/if}
			{:else if msg.role === 'tool'}
				<div class="flex items-center gap-2 pl-9 sm:pl-11 text-xs text-muted-foreground">
					<div class="flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
						<CheckIcon class="size-3" />
						<span>Datos del sistema sincronizados</span>
					</div>
				</div>
			{/if}
		{/each}

		{#if waiting}
			<div class="flex items-center gap-2.5 pl-9 sm:pl-11 text-xs text-muted-foreground">
				<Loader2Icon class="size-4 animate-spin text-primary" />
				<span class="animate-pulse">Analizando información del ERP...</span>
			</div>
		{/if}

		{#if error || assistant.error}
			<div class="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
				<AlertTriangleIcon class="size-4 shrink-0" />
				<span class="break-words">{error || assistant.error}</span>
			</div>
		{/if}
	</div>

	<!-- Barra inferior de entrada -->
	<div class="border-t bg-card p-2 sm:p-3 shrink-0">
		<!-- Indicador de voz inline interactivo -->
		{#if assistant.status !== 'idle'}
			<div class="mb-2 flex items-center justify-between rounded-xl border border-primary/40 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent px-3 py-1.5 text-xs shadow-xs">
				<div class="flex items-center gap-2 overflow-hidden mr-2">
					<div class="relative flex h-3 w-3 shrink-0 items-center justify-center">
						<span
							class="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping {STATUS_STYLE[assistant.status].dot}"
						></span>
						<span
							class="relative inline-flex h-2 w-2 rounded-full {STATUS_STYLE[assistant.status].dot}"
						></span>
					</div>

					<span class="font-medium text-foreground text-xs leading-tight">
						{#if assistant.status === 'listening'}
							{assistant.transcript ? 'Al terminar, tocá Enviar' : 'Te escucho, hablá tranquilo'}
						{:else if assistant.status === 'processing'}
							Interpretando y consultando ERP...
						{:else}
							Asistente hablando...
						{/if}
					</span>
				</div>

				<div class="flex items-center gap-1 shrink-0">
					{#if assistant.status === 'listening' && assistant.transcript.trim()}
						<button
							type="button"
							onclick={assistant.submitNow}
							class="flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 cursor-pointer"
						>
							<SendIcon class="size-4" />
							<span>Enviar</span>
						</button>
					{/if}
					{#if assistant.status === 'speaking'}
						<button
							type="button"
							onclick={assistant.cancelListening}
							class="flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 transition-colors hover:bg-emerald-500/20 cursor-pointer"
						>
							<SquareIcon class="size-2.5" />
							<span>Cortar</span>
						</button>
					{/if}
					<button
						type="button"
						onclick={assistant.cancelListening}
						class="flex items-center gap-1 rounded-md border border-border/60 bg-card px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
						title="Cancelar escucha"
					>
						<XIcon class="size-2.5" />
						<span>Cancelar</span>
					</button>
				</div>
			</div>
		{/if}

		<form
			onsubmit={(e) => {
				e.preventDefault();
				if (assistant.status === 'listening') {
					assistant.submitNow();
				} else {
					send();
				}
			}}
			class="relative flex items-end gap-1.5 sm:gap-2 rounded-xl border bg-background p-1 sm:p-1.5 shadow-xs focus-within:border-primary/80 focus-within:ring-2 focus-within:ring-primary/20 transition-all"
		>
			<textarea
				bind:this={textareaEl}
				bind:value={input}
				oninput={() => {
					// Typing takes over: keep listening would overwrite the correction.
					if (assistant.status === 'listening') assistant.cancelListening();
				}}
				onkeydown={(e) => {
					if (e.key === 'Enter' && !e.shiftKey) {
						e.preventDefault();
						e.currentTarget.form?.requestSubmit();
					}
				}}
				placeholder={assistant.status === 'listening'
					? 'Escuchando...'
					: 'Hacé una pregunta sobre ventas, stock, clientes... (Enter)'}
				rows="1"
				class="field-sizing-content min-h-10 max-h-32 w-full resize-none bg-transparent px-2.5 py-2 text-xs sm:text-sm placeholder:text-muted-foreground/70 focus:outline-none"
			></textarea>

			{#if isMicAvailable}
				<button
					type="button"
					onclick={() => {
						if (assistant.status === 'idle') {
							assistant.startListening(input);
						} else if (assistant.status === 'speaking') {
							assistant.cancelListening();
						} else if (assistant.status === 'listening') {
							if (assistant.transcript.trim()) {
								assistant.submitNow();
							} else {
								assistant.cancelListening();
							}
						}
					}}
					disabled={loading && assistant.status === 'idle'}
					aria-label={assistant.status === 'idle' ? 'Hablar por micrófono' : assistant.status === 'speaking' ? 'Cortar voz' : 'Enviar o cancelar escucha'}
					title={assistant.status === 'idle'
						? 'Hablar por micrófono (1 clic)'
						: assistant.status === 'speaking'
							? 'Cortar voz del asistente'
							: 'Enviar lo hablado'}
					class="flex size-9 shrink-0 items-center justify-center rounded-lg transition-all cursor-pointer {STATUS_STYLE[assistant.status].mic}"
				>
					{#if assistant.status === 'listening'}
						<MicIcon class="size-4" />
					{:else if assistant.status === 'speaking'}
						<Volume2Icon class="size-4" />
					{:else}
						<MicIcon class="size-4 text-primary" />
					{/if}
				</button>
			{/if}

			{#if loading}
				<button type="button" aria-label="Detener" onclick={() => currentAbort?.abort()}
					class="flex items-center gap-1 rounded-lg border px-2 py-1 text-sm">
					<SquareIcon class="size-3" /> Detener
				</button>
			{/if}
			<button
				type="submit"
				disabled={loading || !input.trim()}
				class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
				aria-label="Enviar mensaje"
				title="Enviar mensaje"
			>
				{#if loading}
					<Loader2Icon class="size-4 animate-spin" />
				{:else}
					<SendIcon class="size-4" />
				{/if}
			</button>
		</form>
		<p class="mt-1 text-center text-[10px] text-muted-foreground/70 hidden sm:block">
			El Asistente consulta directamente la base de datos de Sede de Bebidas. Los datos son privados y en tiempo real.
		</p>
	</div>
</div>

<style>
	:global(.ai-prose p) {
		margin-bottom: 0.5rem;
	}
	:global(.ai-prose p:last-child) {
		margin-bottom: 0;
	}
	:global(.ai-prose strong) {
		font-weight: 600;
		color: var(--foreground);
	}
	:global(.ai-prose ul) {
		list-style-type: disc;
		padding-left: 1.25rem;
		margin-bottom: 0.5rem;
	}
	:global(.ai-prose ol) {
		list-style-type: decimal;
		padding-left: 1.25rem;
		margin-bottom: 0.5rem;
	}
	:global(.ai-prose li) {
		margin-bottom: 0.25rem;
	}
	:global(.ai-prose table) {
		width: 100%;
		border-collapse: collapse;
		margin: 0.75rem 0;
		font-size: 0.8125rem;
	}
	:global(.ai-prose th),
	:global(.ai-prose td) {
		border: 1px solid var(--border);
		padding: 0.375rem 0.625rem;
		text-align: left;
	}
	:global(.ai-prose th) {
		background-color: var(--muted);
		font-weight: 600;
	}
	:global(.ai-prose tr:nth-child(even)) {
		background-color: color-mix(in srgb, var(--muted) 40%, transparent);
	}
	:global(.ai-prose pre) {
		background-color: var(--muted);
		border-radius: 0.5rem;
		padding: 0.75rem;
		overflow-x: auto;
		margin: 0.5rem 0;
		font-size: 0.75rem;
	}
	:global(.ai-prose code) {
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	}
</style>
