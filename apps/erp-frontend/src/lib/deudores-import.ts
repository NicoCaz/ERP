/**
 * Parsing e importación revisada de deudores desde Deudores.ods (Hoja1 B:L) o CSV (;).
 * Usa solo APIs estándar (Web Streams DecompressionStream + parser XML propio) sin
 * dependencias externas para correr igual en navegador y en `node --test`.
 */
import type { ContainerBalance, ContainerKind, Debtor, DebtorAction } from './deudores.ts';

export type AmountDirection = 'DEBT' | 'CREDIT';
export type ClientLinkMode = 'unassigned' | 'existing' | 'create';
export type ImportRowStatus = 'pending' | 'importing' | 'imported' | 'conflict' | 'error';

export interface RawCell {
	colIndex: number;
	colLetter: string;
	valueType: string | null;
	numericValue: number | null;
	dateValue: string | null;
	formula: string | null;
	text: string;
}

export interface RawSheetRow {
	rowNumber: number;
	cells: RawCell[];
}

export interface AmbiguousCell {
	col: string;
	text: string;
}

export interface ExcludedCell {
	col: string;
	reason: 'formula' | 'date' | 'total_label';
	raw: string;
}

export interface ExcludedRow {
	rowNumber: number;
	reason: 'section_header' | 'subtotal_row' | 'formula_row';
	detail: string;
}

export interface ImportReviewRow {
	readonly sourceRowNumber: number;
	readonly importKey: string;
	readonly sourceName: string;
	readonly numericParts: number[];
	readonly parsedNumericAmount: number;
	readonly ambiguousTexts: AmbiguousCell[];
	readonly excludedCells: ExcludedCell[];
	readonly requiresManualResolution: boolean;

	// Estado editable por el operador antes de importar
	skip: boolean;
	uncollectible: boolean;
	clientMode: ClientLinkMode;
	linkedClientId: string;
	linkedClientLabel: string;
	newClientName: string;
	newClientAlias: string;
	newClientPhone: string;

	amountDirection: AmountDirection | '';
	amountInput: string;

	includeContainer: boolean;
	containerKind: ContainerKind | '';
	containerLabel: string;
	containerDirection: AmountDirection | '';
	containerQtyInput: string;

	resolutionConfirmed: boolean;
	note: string;

	// Estado de ejecución, reintentos y conflictos
	status: ImportRowStatus;
	statusMessage: string;
	retryable: boolean;
	createRequestId: string | null;
	importRequestId: string | null;
	importedClientId: string | null;
}

export interface ParseImportResult {
	sheetName: string;
	rows: ImportReviewRow[];
	excludedRows: ExcludedRow[];
}

export interface ApiErrorInfo {
	kind: 'auth' | 'conflict' | 'validation' | 'retryable';
	message: string;
	retryable: boolean;
}

export interface ActionPostResult {
	ok: boolean;
	status: number;
	clientId?: string;
	message?: string;
}

export interface RowImportOutcome {
	status: 'imported' | 'conflict' | 'error';
	stopBatch: boolean;
	retryable: boolean;
	message: string;
	createdClient?: { id: string; name: string; alias: string | null; phone: string | null };
	importedClientId?: string;
}

const COL_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'] as const;
const MAX_IMPORT_COL_INDEX = 11; // Columna L (0-indexed)
const DEFAULT_SHEET_NAME = 'Hoja1';

const DATE_TEXT_RE = /^(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})$/;
const TOTAL_LABEL_RE = /^(?:sub\s*)?total(?:es)?\b/i;
const UNCOLLECTIBLE_HEADER_RE = /\bincobrables?\b/i;

export function buildImportKey(rowNumber: number): string {
	if (!Number.isInteger(rowNumber) || rowNumber < 1) {
		throw new Error(`Número de fila inválido: ${rowNumber}`);
	}
	return `deudores:hoja1:${rowNumber}`;
}

export function normalizeSearchText(value: string): string {
	return value
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9\s]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

export function colIndexToLetter(index: number): string {
	if (index >= 0 && index < COL_LETTERS.length) return COL_LETTERS[index];
	let n = index + 1;
	let out = '';
	while (n > 0) {
		const rem = (n - 1) % 26;
		out = String.fromCharCode(65 + rem) + out;
		n = Math.floor((n - 1) / 26);
	}
	return out;
}

// ---------------------------------------------------------------------------
// Extracción ZIP (ODS) usando DecompressionStream('deflate-raw')
// ---------------------------------------------------------------------------

function readUint16LE(view: DataView, offset: number): number {
	return view.getUint16(offset, true);
}

function readUint32LE(view: DataView, offset: number): number {
	return view.getUint32(offset, true);
}

const MAX_ODS_XML_BYTES = 20 * 1024 * 1024;

/**
 * Extrae `content.xml` de un archivo `.ods` (contenedor ZIP estándar).
 * Lee el Central Directory para soportar entradas con data descriptor.
 */
export async function extractOdsContentXml(bytes: Uint8Array, maxXmlBytes = MAX_ODS_XML_BYTES): Promise<string> {
	if (bytes.byteLength < 22) {
		throw new Error('El archivo ODS está vacío o dañado.');
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const minOffset = Math.max(0, bytes.byteLength - 65557);
	let eocdOffset = -1;

	for (let pos = bytes.byteLength - 22; pos >= minOffset; pos--) {
		if (readUint32LE(view, pos) === 0x06054b50) {
			const commentLen = readUint16LE(view, pos + 20);
			if (pos + 22 + commentLen === bytes.byteLength) {
				eocdOffset = pos;
				break;
			}
		}
	}
	if (eocdOffset === -1) {
		throw new Error('No se pudo leer el archivo como ODS (formato ZIP inválido).');
	}

	const cdSize = readUint32LE(view, eocdOffset + 12);
	const cdOffset = readUint32LE(view, eocdOffset + 16);
	if (cdOffset + cdSize > bytes.byteLength) {
		throw new Error('El archivo ODS está truncado.');
	}

	const decoder = new TextDecoder('utf-8');
	let cursor = cdOffset;
	const cdEnd = cdOffset + cdSize;

	while (cursor + 46 <= cdEnd) {
		if (readUint32LE(view, cursor) !== 0x02014b50) {
			throw new Error('Directorio interno del ODS inválido.');
		}
		const compressionMethod = readUint16LE(view, cursor + 10);
		const compressedSize = readUint32LE(view, cursor + 20);
		const nameLen = readUint16LE(view, cursor + 28);
		const extraLen = readUint16LE(view, cursor + 30);
		const commentLen = readUint16LE(view, cursor + 32);
		const localHeaderOffset = readUint32LE(view, cursor + 42);

		const nameStart = cursor + 46;
		const fileName = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
		cursor = nameStart + nameLen + extraLen + commentLen;

		if (fileName !== 'content.xml') continue;

		if (localHeaderOffset + 30 > bytes.byteLength || readUint32LE(view, localHeaderOffset) !== 0x04034b50) {
			throw new Error('Cabecera interna de content.xml inválida.');
		}
		const localNameLen = readUint16LE(view, localHeaderOffset + 26);
		const localExtraLen = readUint16LE(view, localHeaderOffset + 28);
		const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
		const dataEnd = dataStart + compressedSize;
		if (dataEnd > bytes.byteLength) {
			throw new Error('Datos de content.xml truncados en el archivo ODS.');
		}

		const payload = new Uint8Array(bytes.subarray(dataStart, dataEnd));
		if (compressionMethod === 0) {
			if (payload.byteLength > maxXmlBytes) {
				throw new Error('El archivo ODS supera el tamaño máximo permitido.');
			}
			return decoder.decode(payload);
		}
		if (compressionMethod === 8) {
			if (typeof DecompressionStream === 'undefined') {
				throw new Error('Este navegador no soporta descompresión ODS (DecompressionStream). Exportá como CSV con punto y coma.');
			}
			const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
				start(controller) {
					controller.enqueue(payload);
					controller.close();
				}
			}).pipeThrough(new DecompressionStream('deflate-raw'));
			const reader = stream.getReader();
			const chunks: Uint8Array[] = [];
			let total = 0;
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				total += value.byteLength;
				if (total > maxXmlBytes) {
					await reader.cancel();
					throw new Error('El archivo ODS supera el tamaño máximo permitido.');
				}
				chunks.push(value);
			}
			const out = new Uint8Array(total);
			let pos = 0;
			for (const chunk of chunks) {
				out.set(chunk, pos);
				pos += chunk.byteLength;
			}
			return decoder.decode(out);
		}
		throw new Error(`Método de compresión ZIP no soportado en ODS (${compressionMethod}).`);
	}

	throw new Error('El archivo ODS no contiene content.xml.');
}

// ---------------------------------------------------------------------------
// Parser XML liviano para ODF content.xml (browser + Node sin DOMParser)
// ---------------------------------------------------------------------------

interface XmlNode {
	tag: string;
	attrs: Record<string, string>;
	children: Array<XmlNode | string>;
}

const XML_ENTITY_RE = /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g;

function decodeXmlEntities(text: string): string {
	return text.replace(XML_ENTITY_RE, (match, code: string) => {
		if (code === 'amp') return '&';
		if (code === 'lt') return '<';
		if (code === 'gt') return '>';
		if (code === 'quot') return '"';
		if (code === 'apos') return "'";
		if (code.startsWith('#x')) {
			const cp = Number.parseInt(code.slice(2), 16);
			return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
		}
		if (code.startsWith('#')) {
			const cp = Number.parseInt(code.slice(1), 10);
			return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
		}
		return match;
	});
}

function parseXmlAttributes(raw: string): Record<string, string> {
	const attrs: Record<string, string> = {};
	const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
	let m: RegExpExecArray | null;
	while ((m = attrRe.exec(raw)) !== null) {
		attrs[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? '');
	}
	return attrs;
}

/**
 * Parser XML mínimo para tablas ODF. Solo retiene subárboles `<table:table>`
 * para evitar construir nodos de estilos/fuentes innecesarios.
 */
function parseOdsTablesFromXml(xml: string): XmlNode[] {
	const tables: XmlNode[] = [];
	const stack: XmlNode[] = [];
	let i = 0;
	const len = xml.length;

	while (i < len) {
		const lt = xml.indexOf('<', i);
		if (lt === -1) break;

		if (lt > i && stack.length > 0) {
			const chunk = xml.slice(i, lt);
			if (chunk) stack[stack.length - 1].children.push(decodeXmlEntities(chunk));
		}

		if (xml.startsWith('<!--', lt)) {
			const end = xml.indexOf('-->', lt + 4);
			i = end === -1 ? len : end + 3;
			continue;
		}
		if (xml.startsWith('<![CDATA[', lt)) {
			const end = xml.indexOf(']]>', lt + 9);
			if (end === -1) break;
			if (stack.length > 0) stack[stack.length - 1].children.push(xml.slice(lt + 9, end));
			i = end + 3;
			continue;
		}
		if (xml.startsWith('<?', lt) || xml.startsWith('<!', lt)) {
			const end = xml.indexOf('>', lt + 2);
			i = end === -1 ? len : end + 1;
			continue;
		}

		// Buscar cierre `>` respetando comillas en atributos
		let gt = -1;
		let quote: string | null = null;
		for (let p = lt + 1; p < len; p++) {
			const ch = xml[p];
			if (quote) {
				if (ch === quote) quote = null;
			} else if (ch === '"' || ch === "'") {
				quote = ch;
			} else if (ch === '>') {
				gt = p;
				break;
			}
		}
		if (gt === -1) break;

		const rawTag = xml.slice(lt + 1, gt).trim();
		i = gt + 1;

		if (!rawTag) continue;

		if (rawTag.startsWith('/')) {
			const closeTag = rawTag.slice(1).trim();
			if (stack.length > 0 && stack[stack.length - 1].tag === closeTag) {
				const finished = stack.pop()!;
				if (stack.length === 0 && finished.tag === 'table:table') {
					tables.push(finished);
				}
			}
			continue;
		}

		const selfClosing = rawTag.endsWith('/');
		const inner = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
		const spaceIdx = inner.search(/\s/);
		const tagName = spaceIdx === -1 ? inner : inner.slice(0, spaceIdx);
		const attrStr = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);

		if (stack.length === 0 && tagName !== 'table:table') {
			continue;
		}

		const node: XmlNode = {
			tag: tagName,
			attrs: attrStr ? parseXmlAttributes(attrStr) : {},
			children: []
		};

		if (stack.length > 0) {
			stack[stack.length - 1].children.push(node);
		}

		if (selfClosing) {
			if (stack.length === 0 && node.tag === 'table:table') tables.push(node);
		} else {
			stack.push(node);
		}
	}

	return tables;
}

function extractOdfText(node: XmlNode): string {
	let out = '';
	for (const child of node.children) {
		if (typeof child === 'string') {
			out += child;
		} else if (child.tag === 'text:s') {
			const count = Number.parseInt(child.attrs['text:c'] ?? '1', 10);
			out += ' '.repeat(Number.isFinite(count) && count > 0 ? count : 1);
		} else if (child.tag === 'text:tab' || child.tag === 'text:line-break') {
			out += ' ';
		} else {
			out += extractOdfText(child);
		}
	}
	return out;
}

function extractCellText(cellNode: XmlNode): string {
	const paragraphs: string[] = [];
	for (const child of cellNode.children) {
		if (typeof child !== 'string' && child.tag === 'text:p') {
			const text = extractOdfText(child).trim();
			if (text) paragraphs.push(text);
		}
	}
	return paragraphs.join(' ').trim();
}

function collectRowNodes(container: XmlNode, out: XmlNode[]): void {
	for (const child of container.children) {
		if (typeof child === 'string') continue;
		if (child.tag === 'table:table-row') {
			out.push(child);
		} else if (
			child.tag === 'table:table-row-group' ||
			child.tag === 'table:table-header-rows' ||
			child.tag === 'table:table-rows'
		) {
			collectRowNodes(child, out);
		}
	}
}

export function parseOdsXmlToRows(
	xml: string,
	sheetName = DEFAULT_SHEET_NAME
): { sheetName: string; rows: RawSheetRow[] } {
	const tables = parseOdsTablesFromXml(xml);
	if (tables.length === 0) {
		throw new Error('No se encontraron hojas en el archivo ODS.');
	}

	const targetLower = sheetName.toLowerCase();
	const table =
		tables.find((t) => (t.attrs['table:name'] ?? '') === sheetName) ??
		tables.find((t) => (t.attrs['table:name'] ?? '').toLowerCase() === targetLower);

	if (!table) {
		const available = tables.map((t) => t.attrs['table:name'] || '(sin nombre)').join(', ');
		throw new Error(`No se encontró la hoja "${sheetName}". Hojas disponibles: ${available}.`);
	}

	const rowNodes: XmlNode[] = [];
	collectRowNodes(table, rowNodes);

	const rows: RawSheetRow[] = [];
	let currentRowNumber = 1;

	for (const rowNode of rowNodes) {
		const rowRepeatRaw = Number.parseInt(rowNode.attrs['table:number-rows-repeated'] ?? '1', 10);
		const rowRepeat = Number.isFinite(rowRepeatRaw) && rowRepeatRaw > 0 ? rowRepeatRaw : 1;

		const parsedCells: RawCell[] = [];
		let colIdx = 0;

		for (const child of rowNode.children) {
			if (typeof child === 'string') continue;
			if (child.tag !== 'table:table-cell' && child.tag !== 'table:covered-table-cell') continue;
			if (colIdx > MAX_IMPORT_COL_INDEX) break;

			const colRepeatRaw = Number.parseInt(child.attrs['table:number-columns-repeated'] ?? '1', 10);
			const colRepeat = Number.isFinite(colRepeatRaw) && colRepeatRaw > 0 ? colRepeatRaw : 1;

			if (child.tag === 'table:covered-table-cell') {
				colIdx += colRepeat;
				continue;
			}

			const valueType = child.attrs['office:value-type'] ?? null;
			const rawNumeric = child.attrs['office:value'] ?? null;
			const dateValue = child.attrs['office:date-value'] ?? null;
			const formula = child.attrs['table:formula'] ?? null;
			const text = extractCellText(child);

			const isNumericType = valueType === 'float' || valueType === 'currency' || valueType === 'percentage';
			const numericValue = isNumericType && rawNumeric !== null ? Number(rawNumeric) : null;
			const hasContent = Boolean(text || formula || dateValue || (numericValue !== null && Number.isFinite(numericValue)));

			if (hasContent) {
				const endCol = Math.min(colIdx + colRepeat - 1, MAX_IMPORT_COL_INDEX);
				for (let c = colIdx; c <= endCol; c++) {
					parsedCells.push({
						colIndex: c,
						colLetter: colIndexToLetter(c),
						valueType,
						numericValue: numericValue !== null && Number.isFinite(numericValue) ? numericValue : null,
						dateValue,
						formula,
						text
					});
				}
			}

			colIdx += colRepeat;
		}

		// Evita iterar filas vacías repetidas (LibreOffice suele emitir >1M al final de la hoja)
		if (parsedCells.length > 0) {
			// ponytail: límite defensivo de 500 repeticiones por fila con contenido para evitar DoS
			const safeRepeat = Math.min(rowRepeat, 500);
			for (let r = 0; r < safeRepeat; r++) {
				rows.push({ rowNumber: currentRowNumber + r, cells: parsedCells });
			}
		}

		currentRowNumber += rowRepeat;
	}

	return { sheetName: table.attrs['table:name'] ?? sheetName, rows };
}

export async function parseOdsBytes(
	bytes: Uint8Array,
	sheetName = DEFAULT_SHEET_NAME
): Promise<ParseImportResult> {
	const xml = await extractOdsContentXml(bytes);
	const parsed = parseOdsXmlToRows(xml, sheetName);
	return classifySheetRows(parsed.rows, parsed.sheetName);
}

// ---------------------------------------------------------------------------
// Parser CSV con punto y coma (;)
// ---------------------------------------------------------------------------

function parseCsvCellNumber(text: string): number | null {
	const trimmed = text.trim();
	if (!trimmed) return null;
	// Formato argentino con miles y opcional decimal coma: 12.345 o 12.345,50
	if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(trimmed)) {
		const n = Number(trimmed.replace(/\./g, '').replace(',', '.'));
		return Number.isFinite(n) ? n : null;
	}
	// Número simple con punto o coma decimal: 11600, -400, 1234.50, 1234,50
	if (/^[+-]?\d+(?:[.,]\d{1,2})?$/.test(trimmed)) {
		const n = Number(trimmed.replace(',', '.'));
		return Number.isFinite(n) ? n : null;
	}
	return null;
}

function parseSemicolonCsvGrid(csvText: string): string[][] {
	const clean = csvText.replace(/^\uFEFF/, '');
	const rows: string[][] = [];
	let currentRow: string[] = [];
	let field = '';
	let inQuotes = false;

	for (let i = 0; i < clean.length; i++) {
		const ch = clean[i];
		if (inQuotes) {
			if (ch === '"') {
				if (clean[i + 1] === '"') {
					field += '"';
					i++;
				} else {
					inQuotes = false;
				}
			} else {
				field += ch;
			}
		} else if (ch === '"') {
			inQuotes = true;
		} else if (ch === ';') {
			currentRow.push(field);
			field = '';
		} else if (ch === '\r') {
			if (clean[i + 1] === '\n') i++;
			currentRow.push(field);
			rows.push(currentRow);
			currentRow = [];
			field = '';
		} else if (ch === '\n') {
			currentRow.push(field);
			rows.push(currentRow);
			currentRow = [];
			field = '';
		} else {
			field += ch;
		}
	}

	if (field.length > 0 || currentRow.length > 0) {
		currentRow.push(field);
		rows.push(currentRow);
	}
	return rows;
}

export function parseSemicolonCsv(csvText: string): ParseImportResult {
	const grid = parseSemicolonCsvGrid(csvText);
	const rawRows: RawSheetRow[] = [];

	for (let r = 0; r < grid.length; r++) {
		const cols = grid[r];
		const cells: RawCell[] = [];
		const maxCol = Math.min(cols.length - 1, MAX_IMPORT_COL_INDEX);

		for (let c = 0; c <= maxCol; c++) {
			const text = (cols[c] ?? '').trim();
			if (!text) continue;

			if (c === 0) {
				cells.push({
					colIndex: 0,
					colLetter: 'A',
					valueType: 'string',
					numericValue: null,
					dateValue: null,
					formula: null,
					text
				});
				continue;
			}

			if (text.startsWith('=')) {
				cells.push({
					colIndex: c,
					colLetter: colIndexToLetter(c),
					valueType: null,
					numericValue: null,
					dateValue: null,
					formula: text,
					text
				});
				continue;
			}

			if (DATE_TEXT_RE.test(text)) {
				cells.push({
					colIndex: c,
					colLetter: colIndexToLetter(c),
					valueType: 'date',
					numericValue: null,
					dateValue: text,
					formula: null,
					text
				});
				continue;
			}

			const numericValue = parseCsvCellNumber(text);
			if (numericValue !== null) {
				cells.push({
					colIndex: c,
					colLetter: colIndexToLetter(c),
					valueType: 'float',
					numericValue,
					dateValue: null,
					formula: null,
					text
				});
				continue;
			}

			cells.push({
				colIndex: c,
				colLetter: colIndexToLetter(c),
				valueType: 'string',
				numericValue: null,
				dateValue: null,
				formula: null,
				text
			});
		}

		if (cells.length > 0) {
			rawRows.push({ rowNumber: r + 1, cells });
		}
	}

	return classifySheetRows(rawRows, DEFAULT_SHEET_NAME);
}

// ---------------------------------------------------------------------------
// Clasificación de filas Hoja1 B:L
// ---------------------------------------------------------------------------

function isInlineTotalLabel(text: string): boolean {
	return !/\d/.test(text) && TOTAL_LABEL_RE.test(text.trim());
}

function isDateCell(cell: RawCell): boolean {
	if (cell.valueType === 'date' || cell.dateValue !== null) return true;
	return DATE_TEXT_RE.test(cell.text.trim());
}

function formatCentsToInput(cents: number): string {
	const absCents = Math.abs(cents);
	if (absCents === 0) return '';
	const value = absCents / 100;
	return absCents % 100 === 0 ? String(Math.trunc(value)) : value.toFixed(2);
}

export function classifySheetRows(
	rawRows: RawSheetRow[],
	sheetName = DEFAULT_SHEET_NAME
): ParseImportResult {
	const rows: ImportReviewRow[] = [];
	const excludedRows: ExcludedRow[] = [];
	let inUncollectibleSection = false;

	for (const rawRow of rawRows) {
		const cellA = rawRow.cells.find((c) => c.colIndex === 0);
		const cellsBL = rawRow.cells.filter((c) => c.colIndex >= 1 && c.colIndex <= MAX_IMPORT_COL_INDEX);
		const nameA = cellA?.text.trim() ?? '';

		// Encabezado de sección de incobrables (sin montos ni textos reales en B:L)
		if (nameA && UNCOLLECTIBLE_HEADER_RE.test(nameA) && cellsBL.every((c) => Boolean(c.formula))) {
			inUncollectibleSection = true;
			excludedRows.push({
				rowNumber: rawRow.rowNumber,
				reason: 'section_header',
				detail: 'Encabezado de sección: deudores incobrables'
			});
			continue;
		}

		// Fila de total/subtotal explícito en columna A
		if (nameA && TOTAL_LABEL_RE.test(nameA)) {
			excludedRows.push({
				rowNumber: rawRow.rowNumber,
				reason: 'subtotal_row',
				detail: 'Fila de total/subtotal excluida'
			});
			continue;
		}

		// Fila sin nombre en A (ej. subtotal con fórmula en B34 o totales sueltos)
		if (!nameA) {
			const hasFormula = cellsBL.some((c) => Boolean(c.formula));
			excludedRows.push({
				rowNumber: rawRow.rowNumber,
				reason: hasFormula ? 'formula_row' : 'subtotal_row',
				detail: hasFormula ? 'Fila con fórmula sin cliente en columna A' : 'Fila sin cliente en columna A'
			});
			continue;
		}

		let sumCents = 0;
		const numericParts: number[] = [];
		const ambiguousTexts: AmbiguousCell[] = [];
		const excludedCells: ExcludedCell[] = [];

		for (const cell of cellsBL) {
			if (cell.formula) {
				excludedCells.push({ col: cell.colLetter, reason: 'formula', raw: cell.text || cell.formula });
				continue;
			}
			if (isDateCell(cell)) {
				excludedCells.push({ col: cell.colLetter, reason: 'date', raw: cell.text || cell.dateValue || '' });
				continue;
			}
			if (cell.numericValue !== null && Number.isFinite(cell.numericValue)) {
				const cents = Math.round(cell.numericValue * 100);
				sumCents += cents;
				numericParts.push(cents / 100);
				continue;
			}
			if (cell.text) {
				if (isInlineTotalLabel(cell.text)) {
					excludedCells.push({ col: cell.colLetter, reason: 'total_label', raw: cell.text });
				} else {
					ambiguousTexts.push({ col: cell.colLetter, text: cell.text });
				}
			}
		}

		const parsedNumericAmount = sumCents / 100;
		const requiresManualResolution = ambiguousTexts.length > 0;
		const hasNothingToImport = sumCents === 0 && !requiresManualResolution;

		// Dirección inicial: solo preseleccionada cuando hay un saldo numérico puro sin ambigüedad
		let initialDirection: AmountDirection | '' = '';
		if (!requiresManualResolution && sumCents !== 0) {
			initialDirection = sumCents > 0 ? 'DEBT' : 'CREDIT';
		}

		const noteParts = [`Importación Hoja1 fila ${rawRow.rowNumber}`];
		if (ambiguousTexts.length > 0) {
			noteParts.push(ambiguousTexts.map((a) => `${a.col}: ${a.text}`).join(' | '));
		}

		rows.push({
			sourceRowNumber: rawRow.rowNumber,
			importKey: buildImportKey(rawRow.rowNumber),
			sourceName: nameA,
			numericParts,
			parsedNumericAmount,
			ambiguousTexts,
			excludedCells,
			requiresManualResolution,

			skip: hasNothingToImport,
			uncollectible: inUncollectibleSection,
			clientMode: 'unassigned',
			linkedClientId: '',
			linkedClientLabel: '',
			newClientName: nameA,
			newClientAlias: '',
			newClientPhone: '',

			amountDirection: initialDirection,
			amountInput: formatCentsToInput(sumCents),

			includeContainer: false,
			containerKind: '',
			containerLabel: '',
			containerDirection: '',
			containerQtyInput: '',

			resolutionConfirmed: !requiresManualResolution,
			note: noteParts.join(' — '),

			status: 'pending',
			statusMessage: '',
			retryable: false,
			createRequestId: null,
			importRequestId: null,
			importedClientId: null
		});
	}

	return { sheetName, rows, excludedRows };
}

// ---------------------------------------------------------------------------
// Validación de revisión y armado de payloads para /api/deudores
// ---------------------------------------------------------------------------

export function parsePositiveMoneyInput(raw: string): number | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	let normalized = trimmed;
	if (normalized.includes('.') && normalized.includes(',')) {
		normalized = normalized.replace(/\./g, '').replace(',', '.');
	} else if (normalized.includes(',')) {
		normalized = normalized.replace(',', '.');
	}
	if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
	const value = Number(normalized);
	if (!Number.isFinite(value) || value <= 0) return null;
	return Math.round(value * 100) / 100;
}

export function parsePositiveIntInput(raw: string): number | null {
	const trimmed = raw.trim();
	if (!/^\d+$/.test(trimmed)) return null;
	const value = Number.parseInt(trimmed, 10);
	return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function computeSignedAmount(row: ImportReviewRow): number {
	const raw = row.amountInput.trim();
	if (!raw) return 0;
	const mag = parsePositiveMoneyInput(raw);
	if (mag === null || !row.amountDirection) return 0;
	return row.amountDirection === 'CREDIT' ? -mag : mag;
}

export function computeContainerPayload(row: ImportReviewRow): ContainerBalance | undefined {
	if (!row.includeContainer) return undefined;
	const qty = parsePositiveIntInput(row.containerQtyInput);
	const label = row.containerLabel.trim();
	if (!row.containerKind || !row.containerDirection || !label || qty === null) return undefined;
	return {
		kind: row.containerKind,
		label,
		quantity: row.containerDirection === 'CREDIT' ? -qty : qty
	};
}

/**
 * Devuelve null si la fila es válida para importar, o el motivo en español.
 */
export function validateReviewRow(row: ImportReviewRow): string | null {
	if (row.skip || row.status === 'imported') return null;

	// Vinculación explícita de cliente (sin fusiones silenciosas)
	if (row.clientMode === 'unassigned') {
		return 'Vinculá un cliente existente o elegí crear uno nuevo.';
	}
	if (row.clientMode === 'existing' && !row.linkedClientId.trim()) {
		return 'Seleccioná un cliente existente para vincular esta fila.';
	}
	if (row.clientMode === 'create') {
		const trimmedName = row.newClientName.trim();
		if (trimmedName.length < 2) {
			return 'Ingresá el nombre del cliente nuevo (mínimo 2 caracteres).';
		}
		if (trimmedName.length > 80) {
			return 'El nombre del cliente no puede superar 80 caracteres.';
		}
		if (row.newClientAlias.trim().length > 40) {
			return 'El alias no puede superar 40 caracteres.';
		}
		if (row.newClientPhone.trim().length > 30) {
			return 'El teléfono no puede superar 30 caracteres.';
		}
	}

	// Resolución manual obligatoria para texto libre ambiguo
	if (row.requiresManualResolution && !row.resolutionConfirmed) {
		return 'Esta fila tiene texto libre ambiguo: resolvé monto/envase, elegí dirección y confirmá la revisión.';
	}

	// Validación de monto
	const rawAmount = row.amountInput.trim();
	let hasAmount = false;
	if (rawAmount) {
		const parsed = parsePositiveMoneyInput(rawAmount);
		if (parsed === null || parsed > 9_999_999_999.99) {
			return 'Ingresá un monto positivo válido (hasta 2 decimales, sin signo).';
		}
		if (!row.amountDirection) {
			return 'Elegí la dirección del monto (debe al local o a favor del cliente).';
		}
		hasAmount = true;
	}

	// Validación de envase
	let hasContainer = false;
	if (row.includeContainer) {
		if (!row.containerKind) {
			return 'Elegí el tipo de envase (Botella o Cajón).';
		}
		const trimmedLabel = row.containerLabel.trim();
		if (!trimmedLabel) {
			return 'Ingresá la etiqueta del envase (ej. Cerveza 1L, Cajón).';
		}
		if (trimmedLabel.length > 60) {
			return 'La etiqueta del envase no puede superar 60 caracteres.';
		}
		if (!row.containerDirection) {
			return 'Elegí la dirección del envase (debe al local o a favor del cliente).';
		}
		const parsedQty = parsePositiveIntInput(row.containerQtyInput);
		if (parsedQty === null || parsedQty > 10_000) {
			return 'Ingresá una cantidad entera positiva de envases (máximo 10.000).';
		}
		hasContainer = true;
	}

	if (!hasAmount && !hasContainer) {
		return 'Ingresá un monto o un envase para importar, u omití la fila.';
	}

	const trimmedNote = row.note.trim();
	if (trimmedNote.length < 3) {
		return 'Ingresá una nota de auditoría (mínimo 3 caracteres).';
	}
	if (trimmedNote.length > 500) {
		return 'La nota de auditoría no puede superar 500 caracteres.';
	}

	return null;
}

export function buildCreateAction(row: ImportReviewRow, clientRequestId: string): DebtorAction {
	const name = row.newClientName.trim();
	if (!name) throw new Error('Nombre requerido para CREATE.');
	const alias = row.newClientAlias.trim();
	const phone = row.newClientPhone.trim();
	return {
		clientRequestId,
		action: 'CREATE',
		name,
		...(alias ? { alias } : {}),
		...(phone ? { phone } : {})
	};
}

export function buildImportAction(
	row: ImportReviewRow,
	clientId: string,
	clientRequestId: string
): DebtorAction {
	const validationError = validateReviewRow({
		...row,
		clientMode: 'existing',
		linkedClientId: clientId
	});
	if (validationError) {
		throw new Error(validationError);
	}
	const container = computeContainerPayload(row);
	return {
		clientRequestId,
		action: 'IMPORT',
		clientId,
		importKey: row.importKey,
		amount: computeSignedAmount(row),
		...(container ? { container } : {}),
		uncollectible: row.uncollectible,
		note: row.note.trim()
	};
}

/**
 * Sugerencias de solo lectura para ayudar al admin a vincular clientes existentes.
 * Nunca selecciona ni fusiona automáticamente.
 */
export function findCandidateDebtors(sourceName: string, debtors: Debtor[], limit = 3): Debtor[] {
	const needle = normalizeSearchText(sourceName);
	if (!needle) return [];
	const tokens = needle.split(' ').filter((t) => t.length >= 2);
	if (tokens.length === 0) return [];

	const scored: Array<{ debtor: Debtor; score: number }> = [];
	for (const debtor of debtors) {
		const hay = normalizeSearchText(`${debtor.name} ${debtor.alias ?? ''}`);
		if (!hay) continue;
		let score = 0;
		if (hay === needle) score += 100;
		else if (hay.includes(needle) || needle.includes(hay)) score += 50;
		for (const token of tokens) {
			if (hay.includes(token)) score += 10;
		}
		if (score > 0) scored.push({ debtor, score });
	}

	scored.sort((a, b) => b.score - a.score || a.debtor.name.localeCompare(b.debtor.name, 'es'));
	return scored.slice(0, limit).map((s) => s.debtor);
}

// ---------------------------------------------------------------------------
// Ejecución de fila con manejo de conflictos y reintentos idempotentes
// ---------------------------------------------------------------------------

export function classifyApiError(status: number, message?: string): ApiErrorInfo {
	const cleanMsg = message?.trim() || '';
	if (status === 401 || status === 403) {
		return {
			kind: 'auth',
			message: cleanMsg || 'Se requieren permisos de administrador para importar deudores.',
			retryable: false
		};
	}
	if (status === 409) {
		return {
			kind: 'conflict',
			message: cleanMsg || 'Conflicto al importar esta fila (puede existir ya una importación previa).',
			retryable: true
		};
	}
	if (status >= 400 && status < 500) {
		return {
			kind: 'validation',
			message: cleanMsg || `Datos rechazados por el servidor (HTTP ${status}).`,
			retryable: true
		};
	}
	return {
		kind: 'retryable',
		message: cleanMsg || 'Error temporal del servidor o conexión. Podés reintentar sin duplicar.',
		retryable: true
	};
}

export function defaultRequestId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	// Fallback UUID v4 válido para cumplir con la validación UUID de /api/deudores
	return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
		const r = (Math.random() * 16) | 0;
		const v = c === 'x' ? r : (r & 0x3) | 0x8;
		return v.toString(16);
	});
}

export function markRowEdited(row: ImportReviewRow): void {
	if (row.status === 'imported') return;
	row.createRequestId = null;
	row.importRequestId = null;
	if (row.status === 'conflict' || row.status === 'error') {
		row.status = 'pending';
		row.statusMessage = '';
		row.retryable = false;
	}
}

/**
 * Ejecuta CREATE (si corresponde) + IMPORT sobre una fila revisada.
 * - Si CREATE tiene éxito, vincula el clientId inmediatamente en la fila antes de llamar a IMPORT,
 *   evitando duplicar clientes si IMPORT falla y se reintenta.
 * - Reutiliza `importRequestId` ante reintentos de fallos transitorios.
 */
export async function executeRowImport(
	row: ImportReviewRow,
	postAction: (action: DebtorAction) => Promise<ActionPostResult>,
	makeId: () => string = defaultRequestId
): Promise<RowImportOutcome> {
	const validationError = validateReviewRow(row);
	if (validationError) {
		return { status: 'error', stopBatch: false, retryable: true, message: validationError };
	}

	let targetClientId = row.linkedClientId.trim();
	let createdClient: RowImportOutcome['createdClient'];

	if (row.clientMode === 'create') {
		const createReqId = row.createRequestId ?? makeId();
		row.createRequestId = createReqId;
		const createPayload = buildCreateAction(row, createReqId);

		let createRes: ActionPostResult;
		try {
			createRes = await postAction(createPayload);
		} catch {
			return {
				status: 'error',
				stopBatch: false,
				retryable: true,
				message: 'Error de conexión al crear el cliente. Podés reintentar sin duplicar.'
			};
		}

		if (!createRes.ok || !createRes.clientId) {
			const info = classifyApiError(createRes.status, createRes.message);
			if (info.kind === 'validation' || info.kind === 'conflict') {
				row.createRequestId = null;
			}
			return {
				status: info.kind === 'conflict' ? 'conflict' : 'error',
				stopBatch: info.kind === 'auth',
				retryable: info.retryable,
				message: info.message
			};
		}

		targetClientId = createRes.clientId;
		const name = row.newClientName.trim();
		const alias = row.newClientAlias.trim() || null;
		const phone = row.newClientPhone.trim() || null;

		// Persistir vínculo en la fila antes de IMPORT para no recrear en reintentos
		row.clientMode = 'existing';
		row.linkedClientId = targetClientId;
		row.linkedClientLabel = alias ? `${name} (${alias})` : name;
		row.createRequestId = null;
		createdClient = { id: targetClientId, name, alias, phone };
	}

	const importReqId = row.importRequestId ?? makeId();
	row.importRequestId = importReqId;
	const importPayload = buildImportAction(row, targetClientId, importReqId);

	let importRes: ActionPostResult;
	try {
		importRes = await postAction(importPayload);
	} catch {
		return {
			status: 'error',
			stopBatch: false,
			retryable: true,
			message: 'Error de conexión al importar la fila. Podés reintentar sin duplicar.',
			createdClient
		};
	}

	if (!importRes.ok) {
		const info = classifyApiError(importRes.status, importRes.message);
		if (info.kind === 'validation') {
			row.importRequestId = null;
		}
		return {
			status: info.kind === 'conflict' ? 'conflict' : 'error',
			stopBatch: info.kind === 'auth',
			retryable: info.retryable,
			message: info.message,
			createdClient
		};
	}

	const finalClientId = importRes.clientId || targetClientId;
	row.importedClientId = finalClientId;
	return {
		status: 'imported',
		stopBatch: false,
		retryable: false,
		message: 'Importada correctamente.',
		createdClient,
		importedClientId: finalClientId
	};
}
