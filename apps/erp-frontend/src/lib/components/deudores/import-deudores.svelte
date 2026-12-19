<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Badge } from '$lib/components/ui/badge/index.js';
	import UploadIcon from '@lucide/svelte/icons/upload';
	import FileSpreadsheetIcon from '@lucide/svelte/icons/file-spreadsheet';
	import SearchIcon from '@lucide/svelte/icons/search';
	import CircleCheckIcon from '@lucide/svelte/icons/circle-check';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import LoaderCircleIcon from '@lucide/svelte/icons/loader-circle';
	import UserPlusIcon from '@lucide/svelte/icons/user-plus';
	import Link2Icon from '@lucide/svelte/icons/link-2';
	import BanIcon from '@lucide/svelte/icons/ban';
	import XIcon from '@lucide/svelte/icons/x';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import ChevronUpIcon from '@lucide/svelte/icons/chevron-up';
	import { formatMoney } from '$lib/format-price';
	import type { Debtor, DebtorAction } from '$lib/deudores';
	import {
		computeSignedAmount,
		executeRowImport,
		findCandidateDebtors,
		markRowEdited,
		normalizeSearchText,
		parseOdsBytes,
		parseSemicolonCsv,
		validateReviewRow,
		type ActionPostResult,
		type ExcludedRow,
		type ImportReviewRow
	} from '$lib/deudores-import';

	type Props = {
		onimported?: () => void;
	};

	type FilterMode = 'all' | 'pending' | 'manual' | 'ready' | 'skipped' | 'imported' | 'issues';

	let { onimported }: Props = $props();

	let open = $state(false);
	let fileInput = $state<HTMLInputElement | null>(null);
	let fileName = $state('');
	let sheetName = $state('');
	let isParsing = $state(false);
	let isBatchRunning = $state(false);
	let parseError = $state('');
	let globalBanner = $state<{ kind: 'error' | 'info' | 'success'; text: string } | null>(null);

	let rows = $state<ImportReviewRow[]>([]);
	let excludedRows = $state<ExcludedRow[]>([]);
	let showExcluded = $state(false);
	let filter = $state<FilterMode>('all');

	// Catálogo inicial de deudores activos para sugerencias de solo lectura (nunca auto-vincula)
	let knownDebtors = $state<Debtor[]>([]);
	let loadingDebtors = $state(false);
	let debtorsLoadError = $state('');

	// Estado de búsqueda remota por número de fila origen
	let searchQueries = $state<Record<number, string>>({});
	let searchResults = $state<Record<number, Debtor[]>>({});
	let searchLoading = $state<Record<number, boolean>>({});
	let searchErrors = $state<Record<number, string>>({});

	// Contadores derivados para barra de resumen
	const counts = $derived.by(() => {
		let ready = 0;
		let manualPending = 0;
		let skipped = 0;
		let imported = 0;
		let issues = 0;
		let retryableErrors = 0;

		for (const row of rows) {
			if (row.status === 'imported') {
				imported++;
				continue;
			}
			if (row.skip) {
				skipped++;
				continue;
			}
			if (row.status === 'conflict' || row.status === 'error') {
				issues++;
				if (row.status === 'error' && row.retryable) retryableErrors++;
			}
			if (row.requiresManualResolution && !row.resolutionConfirmed) {
				manualPending++;
			}
			if (row.status === 'pending' && validateReviewRow(row) === null) {
				ready++;
			}
		}

		return {
			total: rows.length,
			ready,
			manualPending,
			skipped,
			imported,
			issues,
			retryableErrors
		};
	});

	// Detecta nombres duplicados entre filas activas marcadas como "Crear cliente nuevo"
	const duplicateCreateNames = $derived.by(() => {
		const freq = new Map<string, number>();
		for (const row of rows) {
			if (row.skip || row.status === 'imported' || row.clientMode !== 'create') continue;
			const norm = normalizeSearchText(row.newClientName);
			if (!norm) continue;
			freq.set(norm, (freq.get(norm) ?? 0) + 1);
		}
		const dups = new Set<string>();
		for (const [key, count] of freq) {
			if (count > 1) dups.add(key);
		}
		return dups;
	});

	const visibleRows = $derived.by(() => {
		return rows.filter((row) => {
			if (filter === 'all') return true;
			if (filter === 'imported') return row.status === 'imported';
			if (filter === 'skipped') return row.skip && row.status !== 'imported';
			if (filter === 'issues') return row.status === 'conflict' || row.status === 'error';
			if (filter === 'manual') {
				return !row.skip && row.status !== 'imported' && row.requiresManualResolution && !row.resolutionConfirmed;
			}
			if (filter === 'ready') {
				return !row.skip && row.status === 'pending' && validateReviewRow(row) === null;
			}
			// pending
			return !row.skip && row.status !== 'imported';
		});
	});

	function formatDebtorLabel(d: Debtor): string {
		const parts = [d.name];
		if (d.alias) parts.push(`(${d.alias})`);
		if (d.phone) parts.push(`· ${d.phone}`);
		return parts.join(' ');
	}

	async function readJsonMessage(res: Response): Promise<string | undefined> {
		try {
			const data: unknown = await res.json();
			if (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string') {
				return data.message;
			}
		} catch {
			// Respuesta no JSON
		}
		return undefined;
	}

	async function loadInitialDebtors(): Promise<void> {
		loadingDebtors = true;
		debtorsLoadError = '';
		try {
			const res = await fetch('/api/deudores?q=');
			if (!res.ok) {
				const msg = await readJsonMessage(res);
				debtorsLoadError =
					res.status === 401 || res.status === 403
						? msg || 'Solo administradores pueden consultar e importar deudores.'
						: msg || `No se pudo cargar el listado de clientes (HTTP ${res.status}).`;
				return;
			}
			const data: unknown = await res.json();
			if (Array.isArray(data)) {
				knownDebtors = data as Debtor[];
			}
		} catch {
			debtorsLoadError = 'Error de conexión al consultar /api/deudores.';
		} finally {
			loadingDebtors = false;
		}
	}

	async function searchClientsForRow(rowNumber: number): Promise<void> {
		const q = (searchQueries[rowNumber] ?? '').trim();
		searchLoading = { ...searchLoading, [rowNumber]: true };
		searchErrors = { ...searchErrors, [rowNumber]: '' };
		try {
			const res = await fetch(`/api/deudores?q=${encodeURIComponent(q)}`);
			if (!res.ok) {
				const msg = await readJsonMessage(res);
				searchErrors = {
					...searchErrors,
					[rowNumber]: msg || `Error al buscar clientes (HTTP ${res.status}).`
				};
				return;
			}
			const data: unknown = await res.json();
			if (Array.isArray(data)) {
				searchResults = { ...searchResults, [rowNumber]: data as Debtor[] };
			}
		} catch {
			searchErrors = { ...searchErrors, [rowNumber]: 'Error de conexión al buscar clientes.' };
		} finally {
			searchLoading = { ...searchLoading, [rowNumber]: false };
		}
	}

	async function postDebtorAction(action: DebtorAction): Promise<ActionPostResult> {
		const res = await fetch('/api/deudores', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(action)
		});
		let body: unknown = null;
		try {
			body = await res.json();
		} catch {
			body = null;
		}
		if (res.ok) {
			const clientId =
				body && typeof body === 'object' && 'clientId' in body && typeof body.clientId === 'string'
					? body.clientId
					: undefined;
			return { ok: true, status: res.status, clientId };
		}
		const message =
			body && typeof body === 'object' && 'message' in body && typeof body.message === 'string'
				? body.message
				: undefined;
		return { ok: false, status: res.status, message };
	}

	async function handleFileChange(event: Event): Promise<void> {
		const target = event.target as HTMLInputElement;
		const file = target.files?.[0];
		if (!file) return;

		isParsing = true;
		parseError = '';
		globalBanner = null;
		rows = [];
		excludedRows = [];
		searchQueries = {};
		searchResults = {};
		searchErrors = {};
		filter = 'all';

		try {
			const lowerName = file.name.toLowerCase();
			let parsed;
			if (lowerName.endsWith('.ods')) {
				const buf = await file.arrayBuffer();
				parsed = await parseOdsBytes(new Uint8Array(buf), 'Hoja1');
			} else if (lowerName.endsWith('.csv')) {
				const text = await file.text();
				parsed = parseSemicolonCsv(text);
			} else {
				throw new Error('Formato no soportado. Seleccioná un archivo .ods (Deudores.ods) o .csv separado por punto y coma.');
			}

			fileName = file.name;
			sheetName = parsed.sheetName;
			rows = parsed.rows;
			excludedRows = parsed.excludedRows;

			// Precargar consulta de búsqueda editable con el texto de columna A (sin disparar POST ni vincular)
			const initialQueries: Record<number, string> = {};
			for (const row of parsed.rows) {
				initialQueries[row.sourceRowNumber] = row.sourceName;
			}
			searchQueries = initialQueries;

			if (knownDebtors.length === 0 && !loadingDebtors) {
				await loadInitialDebtors();
			}
		} catch (err) {
			parseError = err instanceof Error ? err.message : 'No se pudo leer el archivo seleccionado.';
			fileName = '';
			sheetName = '';
		} finally {
			isParsing = false;
			if (fileInput) fileInput.value = '';
		}
	}

	function resetImport(): void {
		rows = [];
		excludedRows = [];
		fileName = '';
		sheetName = '';
		parseError = '';
		globalBanner = null;
		searchQueries = {};
		searchResults = {};
		searchErrors = {};
		filter = 'all';
	}

	function linkExistingClient(row: ImportReviewRow, debtor: Debtor): void {
		row.clientMode = 'existing';
		row.linkedClientId = debtor.id;
		row.linkedClientLabel = formatDebtorLabel(debtor);
		markRowEdited(row);
	}

	function switchClientMode(row: ImportReviewRow, mode: 'existing' | 'create'): void {
		row.clientMode = mode;
		if (mode === 'create') {
			row.linkedClientId = '';
			row.linkedClientLabel = '';
		}
		markRowEdited(row);
	}

	function toggleSkip(row: ImportReviewRow): void {
		if (row.status === 'imported' || row.status === 'importing') return;
		row.skip = !row.skip;
		if (row.skip && (row.status === 'conflict' || row.status === 'error')) {
			row.status = 'pending';
			row.statusMessage = '';
			row.retryable = false;
		}
	}

	function registerCreatedClient(created: {
		id: string;
		name: string;
		alias: string | null;
		phone: string | null;
	}): void {
		if (knownDebtors.some((d) => d.id === created.id)) return;
		knownDebtors = [
			...knownDebtors,
			{
				id: created.id,
				name: created.name,
				alias: created.alias,
				phone: created.phone,
				balance: 0,
				dueDate: null,
				uncollectible: false,
				containers: []
			}
		];
	}

	async function runSingleRow(
		row: ImportReviewRow,
		notifyParent = true
	): Promise<{ outcome: 'imported' | 'conflict' | 'error' | 'skipped'; stopBatch: boolean }> {
		if (row.skip || row.status === 'imported' || row.status === 'importing') {
			return { outcome: 'skipped', stopBatch: false };
		}
		const err = validateReviewRow(row);
		if (err) {
			row.status = 'error';
			row.statusMessage = err;
			row.retryable = true;
			return { outcome: 'error', stopBatch: false };
		}

		row.status = 'importing';
		row.statusMessage = 'Enviando...';

		const outcome = await executeRowImport(row, postDebtorAction);
		if (outcome.createdClient) {
			registerCreatedClient(outcome.createdClient);
		}

		row.status = outcome.status;
		row.statusMessage = outcome.message;
		row.retryable = outcome.retryable;

		if (outcome.stopBatch) {
			globalBanner = { kind: 'error', text: outcome.message };
		}

		if (outcome.status === 'imported') {
			if (notifyParent) onimported?.();
			return { outcome: 'imported', stopBatch: false };
		}
		return { outcome: outcome.status, stopBatch: outcome.stopBatch };
	}

	async function runBatch(onlyRetryableErrors: boolean): Promise<void> {
		if (isBatchRunning) return;
		isBatchRunning = true;
		globalBanner = null;

		let importedCount = 0;
		let conflictCount = 0;
		let errorCount = 0;
		let stoppedByAuth = false;

		try {
			for (const row of rows) {
				if (row.skip || row.status === 'imported') continue;
				if (onlyRetryableErrors) {
					if (row.status !== 'error' || !row.retryable) continue;
				} else {
					if (row.status !== 'pending' || validateReviewRow(row) !== null) continue;
				}

				const result = await runSingleRow(row, false);
				if (result.outcome === 'imported') {
					importedCount++;
				} else if (result.outcome === 'conflict') {
					conflictCount++;
				} else if (result.outcome === 'error') {
					errorCount++;
				}

				if (result.stopBatch) {
					stoppedByAuth = true;
					break;
				}
			}

			if (importedCount > 0) {
				onimported?.();
			}

			if (!stoppedByAuth) {
				if (conflictCount > 0 || errorCount > 0) {
					globalBanner = {
						kind: 'info',
						text: `Lote finalizado: ${importedCount} importadas, ${conflictCount} conflictos, ${errorCount} con error. Revisá las filas marcadas para omitir o reintentar.`
					};
				} else if (importedCount > 0) {
					globalBanner = {
						kind: 'success',
						text: `Se importaron ${importedCount} fila${importedCount === 1 ? '' : 's'} correctamente.`
					};
				}
			}
		} finally {
			isBatchRunning = false;
		}
	}
</script>

<datalist id="deudores-import-container-labels">
	<option value="Cerveza 1L"></option>
	<option value="Envase"></option>
	<option value="Cajón"></option>
	<option value="Gaseosa retornable"></option>
</datalist>

<Button
	type="button"
	variant="outline"
	onclick={() => {
		open = true;
		if (knownDebtors.length === 0 && !loadingDebtors) {
			loadInitialDebtors();
		}
	}}
>
	<FileSpreadsheetIcon class="mr-2 size-4" />
	Importar Deudores.ods
</Button>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-5xl max-h-[90vh] flex flex-col overflow-hidden p-0">
		<Dialog.Header class="border-b px-6 pt-5 pb-4 pr-12">
			<div class="flex flex-wrap items-start justify-between gap-3">
				<div class="space-y-1">
					<Dialog.Title class="flex items-center gap-2 text-lg">
						<FileSpreadsheetIcon class="size-5" />
						Importar planilla de deudores (Admin)
					</Dialog.Title>
					<Dialog.Description>
						Leé <code>Deudores.ods</code> (<code>Hoja1</code>, columnas <code>B:L</code>) o un CSV separado por punto y coma
						directamente en el navegador. Revisá cada fila, vinculá o creá el cliente y confirmá antes de importar: no se envía
						nada automáticamente.
					</Dialog.Description>
				</div>

				<div class="flex items-center gap-2">
					<input
						bind:this={fileInput}
						type="file"
						accept=".ods,.csv,application/vnd.oasis.opendocument.spreadsheet,text/csv"
						class="sr-only"
						id="deudores-import-file"
						onchange={handleFileChange}
						disabled={isParsing || isBatchRunning}
					/>
					<Button
						type="button"
						variant="outline"
						disabled={isParsing || isBatchRunning}
						onclick={() => fileInput?.click()}
					>
						{#if isParsing}
							<LoaderCircleIcon class="mr-2 size-4 animate-spin" />
							Leyendo archivo...
						{:else}
							<UploadIcon class="mr-2 size-4" />
							{fileName ? 'Cargar otro archivo' : 'Seleccionar .ods o .csv'}
						{/if}
					</Button>
					{#if fileName}
						<Button type="button" variant="ghost" size="sm" disabled={isBatchRunning} onclick={resetImport}>
							<XIcon class="mr-1 size-4" />
							Limpiar
						</Button>
					{/if}
				</div>
			</div>
		</Dialog.Header>

		<div class="flex-1 overflow-y-auto px-6 py-4 space-y-4">
		{#if parseError}
			<div
				role="alert"
				class="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
			>
				<CircleAlertIcon class="mt-0.5 size-4 shrink-0" />
				<span>{parseError}</span>
			</div>
		{/if}

		{#if debtorsLoadError}
			<div
				role="alert"
				class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200"
			>
				<div class="flex items-center gap-2">
					<TriangleAlertIcon class="size-4 shrink-0" />
					<span>{debtorsLoadError}</span>
				</div>
				<Button type="button" variant="outline" size="sm" disabled={loadingDebtors} onclick={loadInitialDebtors}>
					<RefreshCwIcon class="mr-1 size-3.5" />
					Reintentar carga
				</Button>
			</div>
		{/if}

		{#if globalBanner}
			<div
				role="status"
				class="flex items-start gap-2 rounded-md border p-3 text-sm {globalBanner.kind === 'error'
					? 'border-destructive/40 bg-destructive/10 text-destructive'
					: globalBanner.kind === 'success'
						? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
						: 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'}"
			>
				{#if globalBanner.kind === 'success'}
					<CircleCheckIcon class="mt-0.5 size-4 shrink-0" />
				{:else if globalBanner.kind === 'error'}
					<CircleAlertIcon class="mt-0.5 size-4 shrink-0" />
				{:else}
					<TriangleAlertIcon class="mt-0.5 size-4 shrink-0" />
				{/if}
				<span>{globalBanner.text}</span>
			</div>
		{/if}

		{#if !fileName && !isParsing}
			<div class="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground space-y-2">
				<p class="font-medium text-foreground">Ningún archivo cargado todavía</p>
				<p>
					Se analizan columnas <strong>B:L</strong> de <strong>Hoja1</strong>, excluyendo fechas, fórmulas de totales y filas
					subtotal. La sección <strong>DEUDORES INCOBRABLES</strong> marca automáticamente las filas siguientes como
					incobrables. Todo texto libre ambiguo exige resolución manual y dirección explícita.
				</p>
			</div>
		{:else if rows.length > 0 || excludedRows.length > 0}
			<!-- Barra de resumen y acciones de lote -->
			<div class="rounded-md border bg-muted/30 p-3 space-y-3">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex flex-wrap items-center gap-2 text-sm">
						<span class="font-medium">{fileName}</span>
						<Badge variant="outline">{sheetName}</Badge>
						<Badge variant="secondary">{counts.total} filas</Badge>
						<Badge variant="outline">{counts.ready} listas</Badge>
						{#if counts.manualPending > 0}
							<Badge variant="destructive">{counts.manualPending} requieren resolución</Badge>
						{/if}
						{#if counts.imported > 0}
							<Badge variant="default">{counts.imported} importadas</Badge>
						{/if}
						{#if counts.issues > 0}
							<Badge variant="destructive">{counts.issues} conflictos/errores</Badge>
						{/if}
						{#if counts.skipped > 0}
							<Badge variant="outline">{counts.skipped} omitidas</Badge>
						{/if}
					</div>

					<div class="flex flex-wrap items-center gap-2">
						{#if counts.retryableErrors > 0}
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={isBatchRunning}
								onclick={() => runBatch(true)}
							>
								<RefreshCwIcon class="mr-1.5 size-3.5" />
								Reintentar fallidas ({counts.retryableErrors})
							</Button>
						{/if}
						<Button
							type="button"
							size="sm"
							disabled={isBatchRunning || counts.ready === 0}
							onclick={() => runBatch(false)}
						>
							{#if isBatchRunning}
								<LoaderCircleIcon class="mr-1.5 size-4 animate-spin" />
								Importando...
							{:else}
								Importar filas listas ({counts.ready})
							{/if}
						</Button>
					</div>
				</div>

				<!-- Filtros -->
				<div class="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtrar filas de importación">
					{#each [
						['all', `Todas (${counts.total})`],
						['pending', `Pendientes (${counts.total - counts.imported - counts.skipped})`],
						['manual', `Resolución manual (${counts.manualPending})`],
						['ready', `Listas (${counts.ready})`],
						['issues', `Conflictos/Errores (${counts.issues})`],
						['skipped', `Omitidas (${counts.skipped})`],
						['imported', `Importadas (${counts.imported})`]
					] as const as [key, label] (key)}
						<Button
							type="button"
							role="tab"
							aria-selected={filter === key}
							variant={filter === key ? 'default' : 'ghost'}
							size="sm"
							class="h-7 px-2.5 text-xs"
							onclick={() => (filter = key)}
						>
							{label}
						</Button>
					{/each}
				</div>

				{#if excludedRows.length > 0}
					<div class="border-t pt-2">
						<button
							type="button"
							class="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
							onclick={() => (showExcluded = !showExcluded)}
						>
							{#if showExcluded}
								<ChevronUpIcon class="size-3.5" />
							{:else}
								<ChevronDownIcon class="size-3.5" />
							{/if}
							{excludedRows.length} fila{excludedRows.length === 1 ? '' : 's'} excluida{excludedRows.length === 1 ? '' : 's'}
							automáticamente (totales, fórmulas o encabezados)
						</button>
						{#if showExcluded}
							<ul class="mt-2 space-y-1 text-xs text-muted-foreground pl-4 list-disc">
								{#each excludedRows as ex (ex.rowNumber)}
									<li>Fila {ex.rowNumber}: {ex.detail}</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}
			</div>

			<!-- Listado de filas para revisión manual -->
			{#if visibleRows.length === 0}
				<p class="py-6 text-center text-sm text-muted-foreground">No hay filas en este filtro.</p>
			{:else}
				<div class="space-y-3">
					{#each visibleRows as row (row.importKey)}
						{@const validationError = validateReviewRow(row)}
						{@const candidates = findCandidateDebtors(row.sourceName, knownDebtors)}
						{@const remoteResults = searchResults[row.sourceRowNumber]}
						{@const signedPreview = computeSignedAmount(row)}
						{@const isLocked = row.status === 'imported' || row.status === 'importing'}
						{@const hasDupCreate =
							!row.skip &&
							row.status !== 'imported' &&
							row.clientMode === 'create' &&
							duplicateCreateNames.has(normalizeSearchText(row.newClientName))}

						<div
							class="rounded-lg border p-4 space-y-3 transition-colors {row.status === 'imported'
								? 'border-emerald-500/40 bg-emerald-500/5'
								: row.status === 'conflict'
									? 'border-amber-500/60 bg-amber-500/5'
									: row.status === 'error'
										? 'border-destructive/50 bg-destructive/5'
										: row.skip
											? 'bg-muted/40 opacity-75'
											: row.requiresManualResolution && !row.resolutionConfirmed
												? 'border-amber-400/70'
												: 'bg-background'}"
						>
							<!-- Cabecera de la fila -->
							<div class="flex flex-wrap items-start justify-between gap-2">
								<div class="space-y-1">
									<div class="flex flex-wrap items-center gap-2">
										<span class="font-semibold text-sm">Fila #{row.sourceRowNumber}</span>
										<code class="rounded bg-muted px-1.5 py-0.5 text-xs">{row.importKey}</code>
										{#if row.uncollectible}
											<Badge variant="destructive">Incobrable</Badge>
										{/if}
										{#if row.status === 'imported'}
											<Badge variant="default">Importada</Badge>
										{:else if row.status === 'importing'}
											<Badge variant="secondary">Importando...</Badge>
										{:else if row.status === 'conflict'}
											<Badge variant="destructive">Conflicto</Badge>
										{:else if row.status === 'error'}
											<Badge variant="destructive">Error</Badge>
										{:else if row.skip}
											<Badge variant="outline">Omitida</Badge>
										{:else if row.requiresManualResolution && !row.resolutionConfirmed}
											<Badge variant="destructive">Resolución manual pendiente</Badge>
										{:else if validationError === null}
											<Badge variant="secondary">Lista para importar</Badge>
										{:else}
											<Badge variant="outline">Pendiente</Badge>
										{/if}
									</div>

									<p class="text-sm">
										<span class="text-muted-foreground">Origen (Col A):</span>
										<strong class="ml-1">{row.sourceName}</strong>
									</p>

									{#if row.numericParts.length > 0}
										<p class="text-xs text-muted-foreground">
											Montos numéricos B:L:
											{row.numericParts.map((n) => formatMoney(n)).join(' + ')}
											= <strong class="text-foreground">{formatMoney(row.parsedNumericAmount)}</strong>
										</p>
									{:else if !row.requiresManualResolution}
										<p class="text-xs text-muted-foreground">Sin montos numéricos ni texto libre en B:L.</p>
									{/if}

									{#if row.excludedCells.length > 0}
										<p class="text-xs text-muted-foreground">
											Celdas excluidas en B:L:
											{row.excludedCells
												.map((c) => `${c.col} (${c.reason === 'date' ? `fecha ${c.raw}` : c.reason === 'formula' ? 'fórmula' : 'etiqueta total'})`)
												.join(', ')}
										</p>
									{/if}
								</div>

								<div class="flex items-center gap-2">
									{#if row.status !== 'imported'}
										<Button
											type="button"
											variant={row.skip ? 'secondary' : 'ghost'}
											size="sm"
											disabled={row.status === 'importing' || isBatchRunning}
											onclick={() => toggleSkip(row)}
										>
											<BanIcon class="mr-1 size-3.5" />
											{row.skip ? 'Restaurar fila' : 'Omitir'}
										</Button>
									{/if}
								</div>
							</div>

							<!-- Aviso de texto libre ambiguo -->
							{#if row.ambiguousTexts.length > 0}
								<div class="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs space-y-1">
									<div class="flex items-center gap-1.5 font-medium text-amber-900 dark:text-amber-200">
										<TriangleAlertIcon class="size-3.5 shrink-0" />
										Texto libre ambiguo en B:L — requiere resolución manual y dirección explícita:
									</div>
									<ul class="pl-5 list-disc text-amber-900 dark:text-amber-100">
										{#each row.ambiguousTexts as item (`${item.col}:${item.text}`)}
											<li><strong>Columna {item.col}:</strong> «{item.text}»</li>
										{/each}
									</ul>
								</div>
							{/if}

							{#if !row.skip}
								<!-- Sección 1: Cliente (vincular existente o crear explícitamente) -->
								<div class="rounded-md border bg-muted/20 p-3 space-y-2.5">
									<div class="flex flex-wrap items-center justify-between gap-2">
										<span class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
											1. Cliente (sin fusiones silenciosas)
										</span>
										<div class="flex items-center gap-1.5">
											<Button
												type="button"
												size="sm"
												variant={row.clientMode === 'existing' ? 'default' : 'outline'}
												class="h-7 px-2.5 text-xs"
												disabled={isLocked}
												onclick={() => switchClientMode(row, 'existing')}
											>
												<Link2Icon class="mr-1 size-3.5" />
												Vincular existente
											</Button>
											<Button
												type="button"
												size="sm"
												variant={row.clientMode === 'create' ? 'default' : 'outline'}
												class="h-7 px-2.5 text-xs"
												disabled={isLocked}
												onclick={() => switchClientMode(row, 'create')}
											>
												<UserPlusIcon class="mr-1 size-3.5" />
												Crear nuevo (CREATE)
											</Button>
										</div>
									</div>

									{#if row.clientMode === 'create'}
										<div class="grid grid-cols-1 md:grid-cols-3 gap-2">
											<div class="space-y-1">
												<Label for={`row-${row.sourceRowNumber}-name`} class="text-xs">Nombre *</Label>
												<Input
													id={`row-${row.sourceRowNumber}-name`}
													bind:value={row.newClientName}
													disabled={isLocked}
													oninput={() => markRowEdited(row)}
													placeholder="Nombre del cliente"
												/>
											</div>
											<div class="space-y-1">
												<Label for={`row-${row.sourceRowNumber}-alias`} class="text-xs">Alias (opcional)</Label>
												<Input
													id={`row-${row.sourceRowNumber}-alias`}
													bind:value={row.newClientAlias}
													disabled={isLocked}
													oninput={() => markRowEdited(row)}
													placeholder="Referencia o apodo"
												/>
											</div>
											<div class="space-y-1">
												<Label for={`row-${row.sourceRowNumber}-phone`} class="text-xs">Teléfono (opcional)</Label>
												<Input
													id={`row-${row.sourceRowNumber}-phone`}
													bind:value={row.newClientPhone}
													disabled={isLocked}
													oninput={() => markRowEdited(row)}
													placeholder="Teléfono"
												/>
											</div>
										</div>
										{#if hasDupCreate}
											<p class="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1">
												<TriangleAlertIcon class="size-3.5 shrink-0" />
												Hay otra fila activa marcada para crear el mismo nombre. Creá primero una fila y vinculá la otra para evitar duplicados.
											</p>
										{/if}
									{:else}
										{#if row.linkedClientId}
											<div class="flex flex-wrap items-center justify-between gap-2 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs">
												<span>
													Vinculado a: <strong>{row.linkedClientLabel || row.linkedClientId}</strong>
												</span>
												{#if !isLocked}
													<Button
														type="button"
														variant="ghost"
														size="sm"
														class="h-6 px-2 text-xs"
														onclick={() => {
															row.linkedClientId = '';
															row.linkedClientLabel = '';
															markRowEdited(row);
														}}
													>
														Cambiar
													</Button>
												{/if}
											</div>
										{/if}

										{#if !isLocked}
											<div class="flex gap-2">
												<Input
													aria-label={`Buscar cliente para fila ${row.sourceRowNumber}`}
													value={searchQueries[row.sourceRowNumber] ?? ''}
													oninput={(e) => {
														searchQueries = {
															...searchQueries,
															[row.sourceRowNumber]: (e.currentTarget as HTMLInputElement).value
														};
													}}
													onkeydown={(e) => {
														if (e.key === 'Enter') {
															e.preventDefault();
															searchClientsForRow(row.sourceRowNumber);
														}
													}}
													placeholder="Buscar cliente existente por nombre o alias..."
													class="h-8 text-xs"
												/>
												<Button
													type="button"
													variant="secondary"
													size="sm"
													class="h-8 text-xs"
													disabled={Boolean(searchLoading[row.sourceRowNumber])}
													onclick={() => searchClientsForRow(row.sourceRowNumber)}
												>
													{#if searchLoading[row.sourceRowNumber]}
														<LoaderCircleIcon class="mr-1 size-3.5 animate-spin" />
													{:else}
														<SearchIcon class="mr-1 size-3.5" />
													{/if}
													Buscar
												</Button>
											</div>

											{#if searchErrors[row.sourceRowNumber]}
												<p class="text-xs text-destructive">{searchErrors[row.sourceRowNumber]}</p>
											{/if}

											{#if remoteResults}
												{#if remoteResults.length === 0}
													<p class="text-xs text-muted-foreground">
														Sin coincidencias en el sistema. Podés buscar con otro término o elegir <strong>Crear nuevo</strong>.
													</p>
												{:else}
													<div class="flex flex-wrap items-center gap-1.5">
														<span class="text-xs text-muted-foreground">Resultados:</span>
														{#each remoteResults.slice(0, 6) as debtor (debtor.id)}
															<Button
																type="button"
																size="sm"
																variant={row.linkedClientId === debtor.id ? 'default' : 'outline'}
																class="h-7 px-2 text-xs"
																onclick={() => linkExistingClient(row, debtor)}
															>
																{formatDebtorLabel(debtor)}
															</Button>
														{/each}
													</div>
												{/if}
											{:else if candidates.length > 0 && !row.linkedClientId}
												<div class="flex flex-wrap items-center gap-1.5">
													<span class="text-xs text-muted-foreground">Sugerencias (clic para vincular):</span>
													{#each candidates as debtor (debtor.id)}
														<Button
															type="button"
															size="sm"
															variant="outline"
															class="h-7 px-2 text-xs"
															onclick={() => linkExistingClient(row, debtor)}
														>
															{formatDebtorLabel(debtor)}
														</Button>
													{/each}
												</div>
											{/if}
										{/if}
									{/if}
								</div>

								<!-- Sección 2: Monto, dirección, envases, incobrable y nota -->
								<div class="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
									<div class="md:col-span-4 space-y-1">
										<Label for={`row-${row.sourceRowNumber}-dir`} class="text-xs">Dirección del monto</Label>
										<select
											id={`row-${row.sourceRowNumber}-dir`}
											bind:value={row.amountDirection}
											disabled={isLocked}
											onchange={() => markRowEdited(row)}
											class="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
										>
											<option value="">Elegir dirección...</option>
											<option value="DEBT">Debe al local (+)</option>
											<option value="CREDIT">A favor del cliente (-)</option>
										</select>
									</div>

									<div class="md:col-span-3 space-y-1">
										<Label for={`row-${row.sourceRowNumber}-amount`} class="text-xs">Monto ($ sin signo)</Label>
										<Input
											id={`row-${row.sourceRowNumber}-amount`}
											bind:value={row.amountInput}
											disabled={isLocked}
											oninput={() => markRowEdited(row)}
											placeholder="Ej. 1500"
											inputmode="decimal"
											class="h-9 text-xs"
										/>
									</div>

									<div class="md:col-span-5 space-y-1">
										<Label for={`row-${row.sourceRowNumber}-note`} class="text-xs">Nota de auditoría *</Label>
										<Input
											id={`row-${row.sourceRowNumber}-note`}
											bind:value={row.note}
											disabled={isLocked}
											oninput={() => markRowEdited(row)}
											class="h-9 text-xs"
										/>
									</div>
								</div>

								<div class="flex flex-wrap items-center gap-4 text-xs">
									<label class="inline-flex items-center gap-1.5 cursor-pointer select-none">
										<input
											type="checkbox"
											bind:checked={row.includeContainer}
											disabled={isLocked}
											onchange={() => markRowEdited(row)}
											class="size-4 rounded border-input"
										/>
										Incluir envase
									</label>

									<label class="inline-flex items-center gap-1.5 cursor-pointer select-none">
										<input
											type="checkbox"
											bind:checked={row.uncollectible}
											disabled={isLocked}
											onchange={() => markRowEdited(row)}
											class="size-4 rounded border-input"
										/>
										Marcar como incobrable
									</label>

									{#if signedPreview !== 0}
										<span class="text-muted-foreground">
											Monto a registrar:
											<strong class={signedPreview > 0 ? 'text-foreground' : 'text-emerald-700 dark:text-emerald-300'}>
												{signedPreview > 0 ? '+' : '-'}{formatMoney(Math.abs(signedPreview))}
											</strong>
										</span>
									{/if}
								</div>

								{#if row.includeContainer}
									<div class="grid grid-cols-1 md:grid-cols-12 gap-2 rounded-md border bg-muted/20 p-2.5">
										<div class="md:col-span-3 space-y-1">
											<Label for={`row-${row.sourceRowNumber}-ckind`} class="text-xs">Tipo de envase *</Label>
											<select
												id={`row-${row.sourceRowNumber}-ckind`}
												bind:value={row.containerKind}
												disabled={isLocked}
												onchange={() => markRowEdited(row)}
												class="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
											>
												<option value="">Elegir tipo...</option>
												<option value="BOTTLE">Botella</option>
												<option value="CRATE">Cajón</option>
											</select>
										</div>
										<div class="md:col-span-4 space-y-1">
											<Label for={`row-${row.sourceRowNumber}-clabel`} class="text-xs">Etiqueta *</Label>
											<Input
												id={`row-${row.sourceRowNumber}-clabel`}
												list="deudores-import-container-labels"
												bind:value={row.containerLabel}
												disabled={isLocked}
												oninput={() => markRowEdited(row)}
												placeholder="Ej. Cerveza 1L, Cajón"
												class="h-8 text-xs"
											/>
										</div>
										<div class="md:col-span-3 space-y-1">
											<Label for={`row-${row.sourceRowNumber}-cdir`} class="text-xs">Dirección envase *</Label>
											<select
												id={`row-${row.sourceRowNumber}-cdir`}
												bind:value={row.containerDirection}
												disabled={isLocked}
												onchange={() => markRowEdited(row)}
												class="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
											>
												<option value="">Elegir dirección...</option>
												<option value="DEBT">Debe al local (+)</option>
												<option value="CREDIT">A favor del cliente (-)</option>
											</select>
										</div>
										<div class="md:col-span-2 space-y-1">
											<Label for={`row-${row.sourceRowNumber}-cqty`} class="text-xs">Cantidad *</Label>
											<Input
												id={`row-${row.sourceRowNumber}-cqty`}
												bind:value={row.containerQtyInput}
												disabled={isLocked}
												oninput={() => markRowEdited(row)}
												placeholder="1"
												inputmode="numeric"
												class="h-8 text-xs"
											/>
										</div>
									</div>
								{/if}

								{#if row.requiresManualResolution}
									<label class="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs cursor-pointer select-none">
										<input
											type="checkbox"
											bind:checked={row.resolutionConfirmed}
											disabled={isLocked}
											onchange={() => markRowEdited(row)}
											class="mt-0.5 size-4 rounded border-input"
										/>
										<span>
											Confirmo que resolví manualmente el texto libre de esta fila (importe, envase y dirección).
										</span>
									</label>
								{/if}

								<!-- Pie de fila: estado, conflicto/error y acción individual -->
								<div class="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
									<div class="text-xs">
										{#if row.status === 'imported'}
											<span class="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-medium">
												<CircleCheckIcon class="size-3.5" />
												{row.statusMessage}
											</span>
										{:else if row.status === 'conflict'}
											<span class="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-medium">
												<TriangleAlertIcon class="size-3.5 shrink-0" />
												Conflicto: {row.statusMessage}
											</span>
										{:else if row.status === 'error'}
											<span class="inline-flex items-center gap-1.5 text-destructive font-medium">
												<CircleAlertIcon class="size-3.5 shrink-0" />
												{row.statusMessage}
											</span>
										{:else if validationError}
											<span class="text-muted-foreground">{validationError}</span>
										{:else}
											<span class="text-emerald-700 dark:text-emerald-300">Lista para importar.</span>
										{/if}
									</div>

									{#if row.status !== 'imported'}
										<Button
											type="button"
											size="sm"
											variant={row.status === 'conflict' || row.status === 'error' ? 'outline' : 'default'}
											disabled={isBatchRunning || row.status === 'importing' || validationError !== null}
											onclick={() => runSingleRow(row, true)}
										>
											{#if row.status === 'importing'}
												<LoaderCircleIcon class="mr-1.5 size-3.5 animate-spin" />
												Importando...
											{:else if row.status === 'conflict' || row.status === 'error'}
												<RefreshCwIcon class="mr-1.5 size-3.5" />
												Reintentar fila
											{:else}
												Importar fila
											{/if}
										</Button>
									{/if}
								</div>
							{/if}
						</div>
					{/each}
				</div>
			{/if}
		{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
