/** Saca el markdown y lee los montos en pesos como pesos (el TTS los toma por dólares o decimales). */
export function toSpeechText(text: string): string {
	return text
		.replace(/```[\s\S]*?```/g, '') // bloques de código
		.replace(/^\s*\|?(?:\s*:?-{2,}:?\s*\|)+(?:\s*:?-{2,}:?)?\s*$\n?/gm, '') // separador de tablas
		.replace(/^\s*\|(.*)\|\s*$/gm, (_match, row) => row.split('|').map((c: string) => c.trim()).filter(Boolean).join(', ') + '.') // filas de tablas
		.replace(/`([^`]+)`/g, '$1') // código en línea
		.replace(/\*\*([^*]+)\*\*/g, '$1') // negrita
		.replace(/\*([^*]+)\*/g, '$1') // cursiva
		.replace(/#+\s/g, '') // encabezados
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // links markdown
		.replace(/^[\s*-]+/gm, '') // viñetas de listas
		.replace(/\$\s*(\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?/g, '$1 pesos')
		.replace(/\$\s*(\d+)(?:,\d{1,2})?/g, (_match, n) => {
			const num = parseInt(n, 10);
			return (num >= 1000 ? num.toLocaleString('es-AR') : num) + ' pesos';
		})
		.replace(/\s+/g, ' ')
		.trim();
}

const MAX_SPOKEN_CHARS = 600;

/** What the assistant says out loud: long replies stop at a sentence, the screen has the rest. */
export function toSpokenReply(text: string): string {
	const speech = toSpeechText(text);
	if (speech.length <= MAX_SPOKEN_CHARS) return speech;
	const cut = speech.slice(0, MAX_SPOKEN_CHARS);
	const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
	return `${end > 0 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}.`} El resto está en pantalla.`;
}
