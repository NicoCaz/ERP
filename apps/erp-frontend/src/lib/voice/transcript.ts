const plain = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Joins everything the speech engine recognised, in order. Android resends a phrase as it
 * grows ("cuánto", "cuánto stock"), so a phrase that extends the previous one replaces it.
 */
export function joinSpeech(phrases: string[]): string {
	const kept: string[] = [];
	for (const phrase of phrases) {
		const text = phrase.trim();
		if (!text) continue;
		const last = kept.at(-1);
		if (last !== undefined && `${plain(text)} `.startsWith(`${plain(last)} `)) kept.pop();
		kept.push(text);
	}
	return kept.join(' ');
}
