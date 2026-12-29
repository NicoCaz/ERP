import assert from 'node:assert/strict';
import { it } from 'node:test';
import { TOOL_ARG_SCHEMAS } from '../../ai-guards.ts';
import { buildSystemPrompt } from './prompt.ts';

// Monday 21 December, 22:30 in Argentina (already Tuesday 22 in UTC).
const prompt = buildSystemPrompt(new Date('2026-12-22T01:30:00Z'));

it('gives the model the Argentine weekday, date, 24 h time and yesterday', () => {
	assert.match(prompt, /lunes 2026-12-21 \(22:30 hs/);
	assert.match(prompt, /"Ayer" = domingo 2026-12-20/);
	assert.match(prompt, /"Este mes" = desde 2026-12-01/);
});

it('only names queries that exist', () => {
	for (const name of prompt.match(/\bget_[a-z_]+/g) ?? []) assert.ok(Object.hasOwn(TOOL_ARG_SCHEMAS, name), name);
});
