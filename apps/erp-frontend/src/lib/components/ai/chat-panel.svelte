<script lang="ts">
	import { marked } from 'marked';
	import BotIcon from '@lucide/svelte/icons/bot';
	import SparklesIcon from '@lucide/svelte/icons/sparkles';
	import SendIcon from '@lucide/svelte/icons/arrow-up';
	import RotateCcwIcon from '@lucide/svelte/icons/rotate-ccw';
	import Loader2Icon from '@lucide/svelte/icons/loader-2';
	import CheckIcon from '@lucide/svelte/icons/check';
	import WrenchIcon from '@lucide/svelte/icons/wrench';
	import DollarSignIcon from '@lucide/svelte/icons/dollar-sign';
	import AlertTriangleIcon from '@lucide/svelte/icons/triangle-alert';
	import UsersIcon from '@lucide/svelte/icons/users';
	import TrendingUpIcon from '@lucide/svelte/icons/trending-up';
	import Building2Icon from '@lucide/svelte/icons/building-2';
	import MicIcon from '@lucide/svelte/icons/mic';
	import Volume2Icon from '@lucide/svelte/icons/volume-2';
	import VolumeXIcon from '@lucide/svelte/icons/volume-x';
	import SquareIcon from '@lucide/svelte/icons/square';
	import { VoiceAssistant, isSpeechRecognitionSupported } from '$lib/voice/voice-assistant.svelte';
	import { onDestroy } from 'svelte';

	type ToolCall = {
		id: string;
		type: 'function';
		function: { name: string; arguments: string };
	};

	type Msg =
		| { role: 'user'; content: string }
		| { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
		| { role: 'tool'; tool_call_id: string; content: string; description?: string };

	let messages = $state<Msg[]>([]);
	let input = $state('');
	let loading = $state(false);
	let waiting = $state(false);
	let error = $state<string | null>(null);

	let isMicAvailable = $state(false);

	const assistant = new VoiceAssistant({
		voice: 'nova',
		language: 'es-AR',
		autoSendDelayMs: 1400,
		onSendMessage: async (spokenText) => {
			const reply = await send(spokenText);
			return reply || undefined;
		}
	});

	$effect(() => {
		isMicAvailable = isSpeechRecognitionSupported();
	});

	onDestroy(() => {
		assistant.destroy();
	});

	let scrollContainer = $state<HTMLDivElement | null>(null);
	let textareaEl = $state<HTMLTextAreaElement | null>(null);

	const QUICK_ACTIONS = [
		{
			title: 'Ventas y cobranzas de hoy',
			prompt: '¿Cuáles fueron las ventas, cantidad de pedidos y cobranzas de hoy?',
			icon: DollarSignIcon,
			color: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20'
		},
		{
			title: 'Alertas de stock crítico',
			prompt: '¿Qué productos tienen stock crítico o agotado?',
			icon: AlertTriangleIcon,
			color: 'text-amber-500 bg-amber-500/10 border-amber-500/20'
		},
		{
			title: 'Clientes deudores (Cta. Cte.)',
			prompt: '¿Quiénes son los clientes con mayor deuda acumulada en cuenta corriente?',
			icon: UsersIcon,
			color: 'text-blue-500 bg-blue-500/10 border-blue-500/20'
		},
		{
			title: 'Márgenes y productos top',
			prompt: '¿Cuáles son los productos más vendidos y el margen promedio este mes?',
			icon: TrendingUpIcon,
			color: 'text-purple-500 bg-purple-500/10 border-purple-500/20'
		},
		{
			title: 'Panorama general de KPIs',
			prompt: 'Haceme un resumen general de la operación del negocio hoy (clientes, stock, ventas).',
			icon: Building2Icon,
			color: 'text-primary bg-primary/10 border-primary/20'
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
		// Observar cambios en messages y waiting para autoscroll
		if (messages.length || waiting) {
			setTimeout(scrollToBottom, 50);
		}
	});

	function adjustTextareaHeight() {
		if (!textareaEl) return;
		textareaEl.style.height = 'auto';
		textareaEl.style.height = `${Math.min(textareaEl.scrollHeight, 160)}px`;
	}

	function renderMarkdown(raw: string | null): string {
		if (!raw) return '';
		try {
			return marked.parse(raw, { breaks: true, gfm: true }) as string;
		} catch {
			return raw;
		}
	}

	async function send(overrideText?: string): Promise<string> {
		const text = (overrideText !== undefined ? overrideText : input).trim();
		if (!text || loading) return '';

		error = null;
		input = '';
		if (textareaEl) textareaEl.style.height = 'auto';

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
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					messages: newHistory.map((m) => {
						if (m.role === 'user') return { role: 'user', content: m.content };
						if (m.role === 'assistant')
							return { role: 'assistant', content: m.content, tool_calls: m.tool_calls };
						if (m.role === 'tool')
							return { role: 'tool', tool_call_id: m.tool_call_id, content: m.content };
						return m;
					})
				})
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
						loading = false;
						waiting = false;
					} else if (event.type === 'error') {
						error = event.error;
						loading = false;
						waiting = false;
					}
				}
			}
		} catch (err: any) {
			error = err?.message || 'No se pudo conectar con el servidor de IA.';
		} finally {
			loading = false;
			waiting = false;
		}

		return currentAssistantText;
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
	}

	function resetChat() {
		messages = [];
		error = null;
		input = '';
		if (textareaEl) {
			textareaEl.style.height = 'auto';
			textareaEl.focus();
		}
	}
</script>

<div class="flex h-[calc(100vh-8.5rem)] flex-col rounded-xl border bg-card shadow-sm overflow-hidden">
	<!-- Header del Asistente -->
	<header class="flex items-center justify-between border-b bg-card px-4 py-3 shrink-0">
		<div class="flex items-center gap-2.5">
			<div class="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
				<SparklesIcon class="size-5" />
			</div>
			<div>
				<div class="flex items-center gap-2">
					<h2 class="text-sm font-semibold tracking-tight text-foreground">Asistente IA</h2>
					<span class="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
						Online
					</span>
				</div>
				<p class="text-xs text-muted-foreground">Consultas en tiempo real para Sede de Bebidas</p>
			</div>
		</div>

		<div class="flex items-center gap-2">
			<button
				type="button"
				onclick={() => (assistant.isMuted = !assistant.isMuted)}
				title={assistant.isMuted ? 'Activar voz del asistente' : 'Silenciar voz del asistente'}
				class="flex size-8 items-center justify-center rounded-lg text-xs transition-colors cursor-pointer {assistant.isMuted ? 'text-muted-foreground hover:bg-muted' : 'text-primary bg-primary/10'}"
			>
				{#if assistant.isMuted}
					<VolumeXIcon class="size-4" />
				{:else}
					<Volume2Icon class="size-4" />
				{/if}
			</button>

			{#if messages.length > 0}
				<button
					type="button"
					onclick={resetChat}
					disabled={loading}
					class="flex items-center gap-1.5 rounded-lg border border-border/70 px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors disabled:opacity-50"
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
		class="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5"
	>
		{#if messages.length === 0}
			<!-- Estado inicial con bienvenida y chips rápidos -->
			<div class="mx-auto max-w-2xl py-6 sm:py-10 space-y-6">
				<div class="rounded-2xl border border-primary/20 bg-primary/5 p-5 text-center sm:p-6">
					<div class="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
						<BotIcon class="size-6" />
					</div>
					<h3 class="text-lg font-bold text-foreground">¿En qué puedo ayudarte hoy?</h3>
					<p class="mt-1 text-xs text-muted-foreground sm:text-sm max-w-lg mx-auto">
						Preguntame sobre ventas, cobranzas, productos con stock bajo, saldo fiado de clientes o márgenes financieros del negocio.
					</p>
				</div>

				{#if isMicAvailable}
					<button
						type="button"
						onclick={() => assistant.startListening()}
						class="flex w-full items-center gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3.5 text-left text-xs transition-all hover:bg-primary/10 hover:border-primary/60 cursor-pointer shadow-xs"
					>
						<div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
							<MicIcon class="size-5" />
						</div>
						<div>
							<span class="font-semibold text-foreground text-sm block">🎙️ Hablar por Micrófono (1 clic)</span>
							<span class="text-xs text-muted-foreground">Tocá para hablar y el asistente te responderá con voz fluida</span>
						</div>
					</button>
				{/if}

				<!-- Acciones Rápidas -->
				<div class="space-y-2.5">
					<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
						Consultas frecuentes
					</span>
					<div class="grid gap-2 sm:grid-cols-2">
						{#each QUICK_ACTIONS as action}
							{@const ActionIcon = action.icon}
							<button
								type="button"
								onclick={() => send(action.prompt)}
								class="flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all hover:border-primary/50 hover:bg-accent/50 hover:shadow-xs group"
							>
								<div class="flex size-9 shrink-0 items-center justify-center rounded-lg border {action.color}">
									<ActionIcon class="size-4.5" />
								</div>
								<div class="min-w-0 flex-1">
									<p class="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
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
					<div class="max-w-[88%] sm:max-w-[80%] rounded-2xl rounded-tr-xs bg-primary px-4 py-2.5 text-xs sm:text-sm font-medium text-primary-foreground shadow-xs">
						{msg.content}
					</div>
				</div>
			{:else if msg.role === 'assistant'}
				{#if msg.content}
					<div class="flex items-start gap-3">
						<div class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary mt-0.5">
							<BotIcon class="size-4.5" />
						</div>
						<div class="ai-prose max-w-[90%] sm:max-w-[85%] rounded-2xl rounded-tl-xs border bg-card p-4 text-xs sm:text-sm leading-relaxed shadow-xs text-foreground overflow-x-auto">
							{@html renderMarkdown(msg.content)}
						</div>
					</div>
				{/if}

				{#if msg.tool_calls && msg.tool_calls.length > 0}
					{#each msg.tool_calls as tc}
						<div class="flex items-center gap-2 pl-11 text-xs text-muted-foreground">
							<div class="flex items-center gap-1.5 rounded-md border border-border/80 bg-muted/60 px-2.5 py-1 font-mono text-[11px]">
								<WrenchIcon class="size-3 text-primary animate-pulse" />
								<span>Consultando base de datos ({tc.function.name})...</span>
							</div>
						</div>
					{/each}
				{/if}
			{:else if msg.role === 'tool'}
				<div class="flex items-center gap-2 pl-11 text-xs text-muted-foreground">
					<div class="flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
						<CheckIcon class="size-3" />
						<span>Datos del sistema sincronizados</span>
					</div>
				</div>
			{/if}
		{/each}

		{#if waiting}
			<div class="flex items-center gap-2.5 pl-11 text-xs text-muted-foreground">
				<Loader2Icon class="size-4 animate-spin text-primary" />
				<span class="animate-pulse">Analizando información del ERP...</span>
			</div>
		{/if}

		{#if error}
			<div class="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive flex items-center gap-2">
				<AlertTriangleIcon class="size-4 shrink-0" />
				<span>{error}</span>
			</div>
		{/if}
	</div>

	<!-- Barra inferior de entrada -->
	<div class="border-t bg-card p-3 sm:p-4 shrink-0">
		<!-- Indicador de voz inline con waveform (copiado de horizon-finance-ai) -->
		{#if assistant.status !== 'idle'}
			<div class="mb-2.5 flex items-center justify-between rounded-xl border border-primary/40 bg-gradient-to-r from-primary/10 via-primary/5 to-transparent px-3.5 py-2 text-xs shadow-xs">
				<div class="flex items-center gap-2.5 overflow-hidden">
					<div class="relative flex h-3.5 w-3.5 shrink-0 items-center justify-center">
						<span
							class="absolute inline-flex h-full w-full rounded-full opacity-75 {assistant.status === 'listening'
								? 'animate-ping bg-red-500'
								: assistant.status === 'speaking'
									? 'animate-ping bg-emerald-500'
									: 'animate-ping bg-purple-500'}"
						></span>
						<span
							class="relative inline-flex h-2.5 w-2.5 rounded-full {assistant.status === 'listening'
								? 'bg-red-500'
								: assistant.status === 'speaking'
									? 'bg-emerald-500'
									: 'bg-purple-500'}"
						></span>
					</div>

					<!-- Visualizador de ondas dinámico según audioLevel -->
					{#if assistant.status === 'listening'}
						<div class="flex items-center gap-0.5">
							<span
								class="w-1 rounded-full bg-red-500 transition-all duration-75"
								style="height: {Math.max(4, Math.min(16, 4 + assistant.audioLevel * 20))}px"
							></span>
							<span
								class="w-1 rounded-full bg-red-500 transition-all duration-75"
								style="height: {Math.max(6, Math.min(20, 6 + assistant.audioLevel * 28))}px"
							></span>
							<span
								class="w-1 rounded-full bg-red-500 transition-all duration-75"
								style="height: {Math.max(4, Math.min(16, 4 + assistant.audioLevel * 18))}px"
							></span>
						</div>
					{/if}

					<span class="font-medium text-foreground truncate">
						{#if assistant.status === 'listening'}
							{assistant.transcript ? `"${assistant.transcript}"` : 'Te escucho... hablá libremente'}
						{:else if assistant.status === 'processing'}
							⚡ Interpretando y ejecutando...
						{:else}
							🔊 Asistente hablando (decí 'Pará' o tocá para cortar)...
						{/if}
					</span>
				</div>

				<div class="flex items-center gap-1.5 shrink-0">
					{#if assistant.status === 'speaking'}
						<button
							type="button"
							onclick={assistant.interrupt}
							class="flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 transition-colors hover:bg-emerald-500/20 cursor-pointer"
						>
							<SquareIcon class="size-2.5" />
							Cortar voz
						</button>
					{/if}
					<button
						type="button"
						onclick={assistant.stopListening}
						class="flex items-center gap-1 rounded-md border border-border/60 bg-card px-2 py-0.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
					>
						<SquareIcon class="size-2.5" />
						Cerrar
					</button>
				</div>
			</div>
		{/if}

		<form
			onsubmit={(e) => {
				e.preventDefault();
				send();
			}}
			class="relative flex items-end gap-2 rounded-xl border bg-background p-1.5 shadow-xs focus-within:border-primary/80 focus-within:ring-2 focus-within:ring-primary/20 transition-all"
		>
			<textarea
				bind:this={textareaEl}
				bind:value={input}
				oninput={adjustTextareaHeight}
				onkeydown={handleKeydown}
				placeholder={assistant.status === 'listening'
					? 'Te escucho... hablá libremente'
					: 'Hacé una pregunta sobre ventas, stock, clientes o finanzas... (Enter para enviar)'}
				rows="1"
				class="min-h-10 max-h-36 w-full resize-none bg-transparent px-3 py-2 text-xs sm:text-sm placeholder:text-muted-foreground/70 focus:outline-none"
			></textarea>

			{#if isMicAvailable}
				<button
					type="button"
					onclick={() => {
						if (assistant.status === 'idle') {
							assistant.startListening();
						} else if (assistant.status === 'speaking') {
							assistant.interrupt();
						} else {
							assistant.stopListening();
						}
					}}
					disabled={loading && assistant.status === 'idle'}
					title={assistant.status === 'idle'
						? 'Hablar por micrófono (1 clic)'
						: assistant.status === 'speaking'
							? 'Cortar voz del asistente'
							: 'Detener micrófono'}
					class="flex size-9 shrink-0 items-center justify-center rounded-lg transition-all cursor-pointer {assistant.status === 'listening'
						? 'bg-red-500 text-white shadow-xs ring-2 ring-red-400 ring-offset-1 animate-pulse'
						: assistant.status === 'speaking'
							? 'bg-emerald-500 text-white shadow-xs ring-2 ring-emerald-400 ring-offset-1 animate-pulse'
							: assistant.status === 'processing'
								? 'bg-purple-500 text-white animate-spin'
								: 'border border-border/80 bg-background text-muted-foreground hover:text-foreground hover:bg-muted/60'}"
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

			<button
				type="submit"
				disabled={loading || !input.trim()}
				class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
				title="Enviar mensaje"
			>
				{#if loading}
					<Loader2Icon class="size-4 animate-spin" />
				{:else}
					<SendIcon class="size-4" />
				{/if}
			</button>
		</form>
		<p class="mt-1.5 text-center text-[10px] text-muted-foreground/70">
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
