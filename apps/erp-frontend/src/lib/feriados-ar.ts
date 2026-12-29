// Argentine national holidays (observed dates) and commercial special days, 2025-2027.
// Static on purpose: add a year here when the official calendar is published.

const YEARS = [2025, 2026, 2027];

const EVERY_YEAR: Record<string, string> = {
	'01-01': 'Año Nuevo',
	'03-24': 'Día de la Memoria',
	'04-02': 'Día de Malvinas',
	'05-01': 'Día del Trabajador',
	'05-25': 'Revolución de Mayo',
	'06-20': 'Día de la Bandera',
	'07-09': 'Día de la Independencia',
	'12-08': 'Inmaculada Concepción',
	'12-23': 'Previa de Navidad',
	'12-24': 'Nochebuena',
	'12-25': 'Navidad',
	'12-30': 'Previa de Año Nuevo',
	'12-31': 'Fin de Año'
};

const MOVABLE: Record<string, string> = {
	'2025-03-03': 'Carnaval',
	'2025-03-04': 'Carnaval',
	'2025-04-18': 'Viernes Santo',
	'2025-06-16': 'Paso a la Inmortalidad de Güemes',
	'2025-08-17': 'Paso a la Inmortalidad de San Martín',
	'2025-10-10': 'Día de la Diversidad Cultural',
	'2025-11-24': 'Día de la Soberanía Nacional',
	'2026-02-16': 'Carnaval',
	'2026-02-17': 'Carnaval',
	'2026-04-03': 'Viernes Santo',
	'2026-06-15': 'Paso a la Inmortalidad de Güemes',
	'2026-08-17': 'Paso a la Inmortalidad de San Martín',
	'2026-10-12': 'Día de la Diversidad Cultural',
	'2026-11-23': 'Día de la Soberanía Nacional',
	'2027-02-08': 'Carnaval',
	'2027-02-09': 'Carnaval',
	'2027-03-26': 'Viernes Santo',
	'2027-06-21': 'Paso a la Inmortalidad de Güemes',
	'2027-08-16': 'Paso a la Inmortalidad de San Martín',
	'2027-10-11': 'Día de la Diversidad Cultural',
	'2027-11-20': 'Día de la Soberanía Nacional'
};

const SPECIAL = new Map<string, string>([
	...YEARS.flatMap((y) => Object.entries(EVERY_YEAR).map(([md, label]): [string, string] => [`${y}-${md}`, label])),
	...Object.entries(MOVABLE)
]);

export function getSpecialDateLabel(isoDate: string): string | null {
	return SPECIAL.get(isoDate) ?? null;
}

export function isSpecialDate(isoDate: string): boolean {
	return SPECIAL.has(isoDate);
}
