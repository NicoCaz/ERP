/** Saca el markdown y lee los montos en pesos como pesos (el TTS los toma por dólares o decimales). */
export function toSpeechText(text: string): string {
	return text
		.replace(/```[\s\S]*?```/g, '') // bloques de código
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
