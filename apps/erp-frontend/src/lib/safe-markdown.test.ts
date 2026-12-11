// Run with: node --test-reporter=tap src/lib/safe-markdown.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderSafeMarkdown } from './safe-markdown.ts';

describe('renderSafeMarkdown', () => {
	it('escapes raw HTML instead of rendering it', () => {
		const out = renderSafeMarkdown('hola <img src=x onerror=alert(1)>');
		assert.ok(!out.includes('<img'), out);
		assert.ok(out.includes('&lt;img'), out);
	});

	it('escapes block-level raw HTML', () => {
		const out = renderSafeMarkdown('<script>alert(1)</script>');
		assert.ok(!out.includes('<script'), out);
	});

	it('drops javascript: links but keeps their text', () => {
		const out = renderSafeMarkdown('[click](javascript:alert(1))');
		assert.ok(!out.toLowerCase().includes('javascript:'), out);
		assert.ok(out.includes('click'), out);
	});

	it('does not render images', () => {
		const out = renderSafeMarkdown('![x](https://evil.example/a.png)');
		assert.ok(!out.includes('<img'), out);
	});

	it('keeps normal markdown and https links (previous behavior)', () => {
		const out = renderSafeMarkdown('**Total**: $100\n\n- a\n- b\n\n[web](https://sededebebidas.com.ar)');
		assert.ok(out.includes('<strong>Total</strong>'), out);
		assert.ok(out.includes('<li>a</li>'), out);
		assert.ok(out.includes('href="https://sededebebidas.com.ar"'), out);
	});
	it('escapes tag-like text after kbd/code/pre openers', () => {
		for (const opener of ['<kbd>', '<code>x', '<pre>']) {
			const out = renderSafeMarkdown(`${opener}<svg/onload=alert(1)>`);
			assert.ok(!out.includes('<svg'), `${opener}: ${out}`);
		}
	});
});
