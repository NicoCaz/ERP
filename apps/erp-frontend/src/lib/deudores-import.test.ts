// Correr: node --test src/lib/deudores-import.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import type { Debtor, DebtorAction } from './deudores.ts';
import {
	buildCreateAction,
	buildImportAction,
	buildImportKey,
	defaultRequestId,
	executeRowImport,
	extractOdsContentXml,
	findCandidateDebtors,
	markRowEdited,
	parseOdsBytes,
	parsePositiveIntInput,
	parsePositiveMoneyInput,
	parseSemicolonCsv,
	validateReviewRow
} from './deudores-import.ts';

/**
 * Construye un archivo ZIP mínimo en memoria para probar extracción ODS sin fixtures reales.
 */
function buildZip(entries: Array<{ name: string; content: string; deflate?: boolean }>): Uint8Array {
	const encoder = new TextEncoder();
	const localChunks: Uint8Array[] = [];
	const cdChunks: Uint8Array[] = [];
	let offset = 0;

	for (const entry of entries) {
		const nameBytes = encoder.encode(entry.name);
		const rawBytes = encoder.encode(entry.content);
		const method = entry.deflate ? 8 : 0;
		const payload = entry.deflate ? new Uint8Array(deflateRawSync(rawBytes)) : rawBytes;

		const local = new Uint8Array(30 + nameBytes.length + payload.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(4, 20, true);
		lv.setUint16(8, method, true);
		lv.setUint32(18, payload.length, true);
		lv.setUint32(22, rawBytes.length, true);
		lv.setUint16(26, nameBytes.length, true);
		local.set(nameBytes, 30);
		local.set(payload, 30 + nameBytes.length);
		localChunks.push(local);

		const cd = new Uint8Array(46 + nameBytes.length);
		const cv = new DataView(cd.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(4, 20, true);
		cv.setUint16(6, 20, true);
		cv.setUint16(10, method, true);
		cv.setUint32(20, payload.length, true);
		cv.setUint32(24, rawBytes.length, true);
		cv.setUint16(28, nameBytes.length, true);
		cv.setUint32(42, offset, true);
		cd.set(nameBytes, 46);
		cdChunks.push(cd);

		offset += local.length;
	}

	const cdSize = cdChunks.reduce((acc, c) => acc + c.length, 0);
	const eocd = new Uint8Array(22);
	const ev = new DataView(eocd.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(8, entries.length, true);
	ev.setUint16(10, entries.length, true);
	ev.setUint32(12, cdSize, true);
	ev.setUint32(16, offset, true);

	const total = offset + cdSize + eocd.length;
	const out = new Uint8Array(total);
	let pos = 0;
	for (const chunk of [...localChunks, ...cdChunks, eocd]) {
		out.set(chunk, pos);
		pos += chunk.length;
	}
	return out;
}

const SAMPLE_ODS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0">
  <office:body>
    <office:spreadsheet>
      <table:table table:name="Hoja1">
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Cliente Alfa &amp; Hnos</text:p></table:table-cell>
          <table:table-cell office:value-type="float" office:value="11600"><text:p>11600</text:p></table:table-cell>
          <table:table-cell office:value-type="float" office:value="4400.5"><text:p>4400,5</text:p></table:table-cell>
          <table:table-cell table:number-columns-repeated="9"/>
          <table:table-cell office:value-type="float" office:value="16000.5" table:formula="of:=SUM([.B1:.L1])"><text:p>16000,5</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Cliente Beta</text:p></table:table-cell>
          <table:table-cell office:value-type="string"><text:p>17000<text:s/>PRODUCTO</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Cliente Cero</text:p></table:table-cell>
          <table:table-cell table:number-columns-repeated="11"/>
          <table:table-cell office:value-type="float" office:value="0" table:formula="of:=SUM([.B3:.L3])"><text:p>0</text:p></table:table-cell>
        </table:table-row>
        <table:table-row-group>
          <table:table-row>
            <table:table-cell office:value-type="string"><text:p>Cliente Grupo</text:p></table:table-cell>
            <table:table-cell office:value-type="float" office:value="39790"><text:p>39790</text:p></table:table-cell>
            <table:table-cell office:value-type="date" office:date-value="2026-12-13"><text:p>13/12/26</text:p></table:table-cell>
          </table:table-row>
        </table:table-row-group>
        <table:table-row table:number-rows-repeated="2"/>
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Cliente Envase</text:p></table:table-cell>
          <table:table-cell office:value-type="string"><text:p>1 cajon</text:p></table:table-cell>
          <table:table-cell table:number-columns-repeated="5"/>
          <table:table-cell office:value-type="string"><text:p>Total deuda a favor</text:p></table:table-cell>
          <table:table-cell/>
          <table:table-cell office:value-type="float" office:value="0" table:formula="of:=SUM([.O4:.P20])"><text:p>0</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Cliente Credito</text:p></table:table-cell>
          <table:table-cell office:value-type="string"><text:p>8 A FAVOR</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>DEUDORES INCOBRABLES</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Cliente Incobrable 1</text:p></table:table-cell>
          <table:table-cell office:value-type="float" office:value="4500"><text:p>4500</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell/>
          <table:table-cell office:value-type="float" office:value="4500" table:formula="of:=SUM([.B10:.B10])"><text:p>4500</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Total</text:p></table:table-cell>
        </table:table-row>
        <table:table-row table:number-rows-repeated="1048500"/>
      </table:table>
      <table:table table:name="Hoja2">
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>No debe leerse</text:p></table:table-cell>
          <table:table-cell office:value-type="float" office:value="99999"><text:p>99999</text:p></table:table-cell>
        </table:table-row>
      </table:table>
    </office:spreadsheet>
  </office:body>
</office:document-content>`;

describe('parseOdsBytes', () => {
	it('parses deflated ODS Hoja1 B:L with row groups, repeated rows, dates, formulas, and incobrables', async () => {
		const ods = buildZip([
			{ name: 'mimetype', content: 'application/vnd.oasis.opendocument.spreadsheet', deflate: false },
			{ name: 'content.xml', content: SAMPLE_ODS_XML, deflate: true }
		]);

		const res = await parseOdsBytes(ods);
		assert.equal(res.sheetName, 'Hoja1');
		assert.equal(res.rows.length, 7);
		assert.equal(res.excludedRows.length, 3);
		assert.deepEqual(
			res.excludedRows.map((e) => [e.rowNumber, e.reason]),
			[
				[9, 'section_header'],
				[11, 'formula_row'],
				[12, 'subtotal_row']
			]
		);

		// Fila 1: suma B+C en centavos exactos, ignora fórmula en M
		const r1 = res.rows[0];
		assert.equal(r1.sourceRowNumber, 1);
		assert.equal(r1.importKey, 'deudores:hoja1:1');
		assert.equal(r1.sourceName, 'Cliente Alfa & Hnos');
		assert.equal(r1.parsedNumericAmount, 16000.5);
		assert.equal(r1.amountDirection, 'DEBT');
		assert.equal(r1.requiresManualResolution, false);
		assert.equal(r1.uncollectible, false);
		assert.equal(r1.clientMode, 'unassigned');

		// Fila 2: texto libre ambiguo con <text:s/> -> resolución manual obligatoria
		const r2 = res.rows[1];
		assert.equal(r2.sourceRowNumber, 2);
		assert.equal(r2.importKey, 'deudores:hoja1:2');
		assert.equal(r2.requiresManualResolution, true);
		assert.equal(r2.resolutionConfirmed, false);
		assert.equal(r2.amountDirection, '');
		assert.deepEqual(r2.ambiguousTexts, [{ col: 'B', text: '17000 PRODUCTO' }]);

		// Fila 3: sin saldo en B:L -> omitida por defecto
		const r3 = res.rows[2];
		assert.equal(r3.sourceRowNumber, 3);
		assert.equal(r3.skip, true);

		// Fila 4 (dentro de table-row-group): fecha en C excluida
		const r4 = res.rows[3];
		assert.equal(r4.sourceRowNumber, 4);
		assert.equal(r4.importKey, 'deudores:hoja1:4');
		assert.equal(r4.parsedNumericAmount, 39790);
		assert.equal(r4.requiresManualResolution, false);
		assert.deepEqual(r4.excludedCells, [{ col: 'C', reason: 'date', raw: '13/12/26' }]);

		// Fila 7 (salta 2 filas repetidas 5 y 6): excluye H total_label y J fórmula, conserva B ambiguo
		const r7 = res.rows[4];
		assert.equal(r7.sourceRowNumber, 7);
		assert.equal(r7.importKey, 'deudores:hoja1:7');
		assert.deepEqual(r7.ambiguousTexts, [{ col: 'B', text: '1 cajon' }]);
		assert.deepEqual(r7.excludedCells, [
			{ col: 'H', reason: 'total_label', raw: 'Total deuda a favor' },
			{ col: 'J', reason: 'formula', raw: '0' }
		]);

		// Fila 8: texto libre crédito ambiguo ("8 A FAVOR")
		const r8 = res.rows[5];
		assert.equal(r8.sourceRowNumber, 8);
		assert.equal(r8.requiresManualResolution, true);
		assert.equal(r8.amountDirection, '');

		// Fila 10: bajo DEUDORES INCOBRABLES
		const r10 = res.rows[6];
		assert.equal(r10.sourceRowNumber, 10);
		assert.equal(r10.importKey, 'deudores:hoja1:10');
		assert.equal(r10.uncollectible, true);
		assert.equal(r10.parsedNumericAmount, 4500);
	});

	it('supports uncompressed (stored) ODS zip entries and errors if Hoja1 is missing', async () => {
		const xmlOnlyHoja2 = SAMPLE_ODS_XML.replace('table:name="Hoja1"', 'table:name="OtraHoja"');
		const ods = buildZip([{ name: 'content.xml', content: xmlOnlyHoja2, deflate: false }]);
		await assert.rejects(() => parseOdsBytes(ods), /No se encontró la hoja "Hoja1"/);
	});

	it('rejects oversized stored and deflated ODS content.xml payloads', async () => {
		const big = 'A'.repeat(1024);
		const stored = buildZip([{ name: 'content.xml', content: big, deflate: false }]);
		const deflated = buildZip([{ name: 'content.xml', content: big, deflate: true }]);
		await assert.rejects(() => extractOdsContentXml(stored, 512), /tamaño máximo/);
		await assert.rejects(() => extractOdsContentXml(deflated, 512), /tamaño máximo/);
	});
});

describe('parseSemicolonCsv', () => {
	it('parses semicolon CSV rows preserving original row numbers, excluding dates/formulas/totals', () => {
		const csv = [
			'\uFEFFCliente Uno;1.200,50;300;13/12/26;;;;;;;;;=SUM(B1:L1)',
			'Cliente Dos;400 a favor',
			'DEUDORES INCOBRABLES;',
			'Cliente Tres;2500;=SUM(B4:L4)',
			';=SUM(B1:B4)',
			'Total;4000'
		].join('\r\n');

		const res = parseSemicolonCsv(csv);
		assert.equal(res.rows.length, 3);
		assert.equal(res.excludedRows.length, 3);

		assert.equal(res.rows[0].importKey, 'deudores:hoja1:1');
		assert.equal(res.rows[0].parsedNumericAmount, 1500.5);
		assert.equal(res.rows[0].excludedCells[0].reason, 'date');

		assert.equal(res.rows[1].importKey, 'deudores:hoja1:2');
		assert.equal(res.rows[1].requiresManualResolution, true);

		assert.equal(res.rows[2].importKey, 'deudores:hoja1:4');
		assert.equal(res.rows[2].uncollectible, true);
		assert.equal(res.rows[2].parsedNumericAmount, 2500);
		assert.equal(res.rows[2].excludedCells[0].reason, 'formula');
	});
});

describe('validateReviewRow & payload builders', () => {
	it('requires explicit client link or CREATE and never silently merges candidates', () => {
		const { rows } = parseSemicolonCsv('Kiosco Norte;1500');
		const row = rows[0];
		const existing: Debtor[] = [
			{
				id: 'cli-1',
				name: 'Kiosco Norte',
				alias: null,
				phone: null,
				balance: 0,
				dueDate: null,
				uncollectible: false,
				containers: []
			}
		];

		// Aunque exista coincidencia exacta, la fila arranca sin asignar
		assert.equal(findCandidateDebtors(row.sourceName, existing).length, 1);
		assert.equal(row.clientMode, 'unassigned');
		assert.match(validateReviewRow(row) ?? '', /Vinculá un cliente existente/);

		row.clientMode = 'existing';
		row.linkedClientId = 'cli-1';
		assert.equal(validateReviewRow(row), null);
	});

	it('blocks ambiguous free-text rows until explicit direction and confirmation are provided', () => {
		const { rows } = parseSemicolonCsv('Cliente Texto;2 envases debe\nCliente Favor;400 a favor');
		const envRow = rows[0];
		envRow.clientMode = 'existing';
		envRow.linkedClientId = 'cli-10';

		assert.match(validateReviewRow(envRow) ?? '', /texto libre ambiguo/i);

		envRow.resolutionConfirmed = true;
		assert.match(validateReviewRow(envRow) ?? '', /Ingresá un monto o un envase/);

		envRow.includeContainer = true;
		envRow.containerKind = 'BOTTLE';
		envRow.containerLabel = 'Cerveza 1L';
		envRow.containerQtyInput = '2';
		// Sin dirección explícita sigue bloqueada
		assert.match(validateReviewRow(envRow) ?? '', /dirección del envase/);

		envRow.containerDirection = 'DEBT';
		assert.equal(validateReviewRow(envRow), null);

		const envPayload = buildImportAction(envRow, 'cli-10', 'req-env');
		assert.deepEqual(envPayload, {
			clientRequestId: 'req-env',
			action: 'IMPORT',
			clientId: 'cli-10',
			importKey: 'deudores:hoja1:1',
			amount: 0,
			container: { kind: 'BOTTLE', label: 'Cerveza 1L', quantity: 2 },
			uncollectible: false,
			note: envRow.note
		});

		// Crédito a favor del cliente -> monto negativo explícito
		const credRow = rows[1];
		credRow.clientMode = 'existing';
		credRow.linkedClientId = 'cli-20';
		credRow.amountInput = '400';
		credRow.resolutionConfirmed = true;
		assert.match(validateReviewRow(credRow) ?? '', /dirección del monto/);

		credRow.amountDirection = 'CREDIT';
		assert.equal(validateReviewRow(credRow), null);

		const credPayload = buildImportAction(credRow, 'cli-20', 'req-cred');
		assert.equal(credPayload.action, 'IMPORT');
		if (credPayload.action === 'IMPORT') {
			assert.equal(credPayload.amount, -400);
			assert.equal(credPayload.container, undefined);
			assert.equal(credPayload.importKey, 'deudores:hoja1:2');
		}
	});

	it('keeps importKey strictly tied to original row number independent of edits and client', () => {
		const { rows } = parseSemicolonCsv('\n\nCliente Original;500');
		const row = rows[0];
		assert.equal(row.sourceRowNumber, 3);
		assert.equal(row.importKey, 'deudores:hoja1:3');

		row.newClientName = 'Nombre Editado';
		row.clientMode = 'existing';
		row.linkedClientId = 'cli-A';
		row.amountInput = '750,25';
		row.amountDirection = 'CREDIT';
		row.uncollectible = true;

		const p1 = buildImportAction(row, 'cli-A', 'req-1');
		const p2 = buildImportAction(row, 'cli-B', 'req-2');
		assert.equal(p1.action, 'IMPORT');
		assert.equal(p2.action, 'IMPORT');
		if (p1.action === 'IMPORT' && p2.action === 'IMPORT') {
			assert.equal(p1.importKey, buildImportKey(3));
			assert.equal(p2.importKey, 'deudores:hoja1:3');
			assert.equal(p1.amount, -750.25);
		}
	});

	it('validates positive money, integer, UUID request IDs and backend field limits', () => {
		assert.equal(parsePositiveMoneyInput('1.250,50'), 1250.5);
		assert.equal(parsePositiveMoneyInput('1250.5'), 1250.5);
		assert.equal(parsePositiveMoneyInput('-100'), null);
		assert.equal(parsePositiveMoneyInput('0'), null);
		assert.equal(parsePositiveMoneyInput('10.123'), null);
		assert.equal(parsePositiveIntInput('3'), 3);
		assert.equal(parsePositiveIntInput('0'), null);
		assert.equal(parsePositiveIntInput('1.5'), null);
		assert.match(defaultRequestId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

		const { rows } = parseSemicolonCsv('A;500');
		const row = rows[0];
		row.clientMode = 'create';
		assert.match(validateReviewRow(row) ?? '', /mínimo 2 caracteres/);
		row.newClientName = 'Cliente Valido';
		row.note = 'ok';
		assert.match(validateReviewRow(row) ?? '', /mínimo 3 caracteres/);
	});
});

describe('executeRowImport conflicts and retries', () => {
	it('creates client once, links it, and reuses importRequestId on transient IMPORT retry', async () => {
		const { rows } = parseSemicolonCsv('Cliente Nuevo;3200');
		const row = rows[0];
		row.clientMode = 'create';
		row.newClientName = 'Cliente Nuevo';
		row.newClientAlias = 'Esquina';

		const calls: DebtorAction[] = [];
		let seq = 0;
		const makeId = () => `req-${++seq}`;
		let importAttempt = 0;

		const postAction = async (action: DebtorAction) => {
			calls.push(action);
			if (action.action === 'CREATE') {
				return { ok: true, status: 201, clientId: 'cli-created-1' };
			}
			importAttempt++;
			if (importAttempt === 1) {
				return { ok: false, status: 503, message: 'Servicio temporalmente no disponible' };
			}
			return { ok: true, status: 200, clientId: 'cli-created-1' };
		};

		// Intento 1: CREATE OK -> IMPORT 503
		const first = await executeRowImport(row, postAction, makeId);
		assert.equal(first.status, 'error');
		assert.equal(first.retryable, true);
		assert.equal(first.createdClient?.id, 'cli-created-1');
		assert.equal(row.clientMode, 'existing');
		assert.equal(row.linkedClientId, 'cli-created-1');
		assert.equal(row.importRequestId, 'req-2');

		// Intento 2: NO repite CREATE y reutiliza exactamente req-2 en IMPORT
		const second = await executeRowImport(row, postAction, makeId);
		assert.equal(second.status, 'imported');
		assert.equal(second.importedClientId, 'cli-created-1');
		assert.equal(calls.length, 3);
		assert.equal(calls[0].action, 'CREATE');
		assert.equal(calls[1].action, 'IMPORT');
		assert.equal(calls[2].action, 'IMPORT');
		assert.equal(calls[1].clientRequestId, 'req-2');
		assert.equal(calls[2].clientRequestId, 'req-2');
	});

	it('classifies 409 conflicts distinctly and resets importRequestId after user edits', async () => {
		const { rows } = parseSemicolonCsv('Cliente Repetido;900');
		const row = rows[0];
		row.clientMode = 'existing';
		row.linkedClientId = 'cli-9';

		const sentIds: string[] = [];
		let seq = 0;
		const outcome = await executeRowImport(
			row,
			async (action) => {
				sentIds.push(action.clientRequestId);
				return { ok: false, status: 409, message: 'Ya existe una importación con importKey deudores:hoja1:1' };
			},
			() => `id-${++seq}`
		);

		assert.equal(outcome.status, 'conflict');
		assert.equal(outcome.stopBatch, false);
		assert.match(outcome.message, /deudores:hoja1:1/);
		assert.equal(row.importRequestId, 'id-1');

		// Al editar la fila se invalida el requestId anterior para reintentar con payload modificado
		row.status = 'conflict';
		markRowEdited(row);
		assert.equal(row.importRequestId, null);
		assert.equal(row.status, 'pending');
	});

	it('stops batch on 403 admin-only errors and clears createRequestId on CREATE conflict', async () => {
		const { rows } = parseSemicolonCsv('Cliente X;500');
		const row = rows[0];
		row.clientMode = 'create';
		row.newClientName = 'Cliente X';

		const createConflict = await executeRowImport(
			row,
			async () => ({ ok: false, status: 409, message: 'Cliente duplicado' }),
			() => 'cr-1'
		);
		assert.equal(createConflict.status, 'conflict');
		assert.equal(row.createRequestId, null);

		const forbidden = await executeRowImport(
			row,
			async () => ({ ok: false, status: 403, message: 'Solo administradores' }),
			() => 'cr-2'
		);
		assert.equal(forbidden.status, 'error');
		assert.equal(forbidden.stopBatch, true);
		assert.equal(forbidden.retryable, false);

		// Verifica shape de CREATE sin campos vacíos opcionales
		const createAction = buildCreateAction(row, 'cr-3');
		assert.deepEqual(createAction, {
			clientRequestId: 'cr-3',
			action: 'CREATE',
			name: 'Cliente X'
		});
	});
});
