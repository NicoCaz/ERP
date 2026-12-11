// Pure rules for role/activation changes on the users page. The server action is the authority.
const OWNER = 'PROPIETARIO';

type Actor = { id: string; role: string };
type Target = { id: string; role: string; isActive: boolean };
export type UserChange = { role?: string; isActive?: boolean };

/** Returns a Spanish error message when the change is not allowed, or null when it is. */
export function userChangeError(
	actor: Actor,
	target: Target,
	change: UserChange,
	activeOwners: number
): string | null {
	const roleChanges = change.role !== undefined && change.role !== target.role;

	if (actor.id === target.id) {
		if (roleChanges) return 'No podés cambiar tu propio rol.';
		if (change.isActive === false) return 'No podés desactivarte a vos mismo.';
	}
	if (roleChanges && (change.role === OWNER || target.role === OWNER) && actor.role !== OWNER) {
		return 'Solo un propietario puede asignar o quitar el rol de propietario.';
	}
	if (target.role === OWNER && change.isActive !== undefined && change.isActive !== target.isActive && actor.role !== OWNER) {
		return 'Solo un propietario puede activar o desactivar a otro propietario.';
	}
	const losesOwner = target.role === OWNER && target.isActive && (roleChanges || change.isActive === false);
	if (losesOwner && activeOwners <= 1) return 'Debe quedar al menos un propietario activo.';
	return null;
}
