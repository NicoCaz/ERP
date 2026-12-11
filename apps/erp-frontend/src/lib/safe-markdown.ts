import { Marked } from 'marked';

// Model replies can echo text typed by other users (expense notes, product or
// client names), so they are untrusted: raw HTML and images are shown as text
// and links only keep safe schemes.
const SAFE_HREF = /^(https?:|mailto:|tel:)/i;

const escapeHtml = (text: string) =>
	text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const md = new Marked({
	breaks: true,
	gfm: true,
	renderer: {
		html: ({ text }) => escapeHtml(text),
		image: ({ text }) => escapeHtml(text),
		link(token) {
			return SAFE_HREF.test(token.href) ? false : escapeHtml(token.text);
		}
	}
});

export function renderSafeMarkdown(raw: string | null): string {
	if (!raw) return '';
	try {
		return md.parse(raw) as string;
	} catch {
		return escapeHtml(raw);
	}
}
