export const ALREADY_SAVED = 'Esta operación ya quedó guardada. Revisá la lista antes de cargarla de nuevo.';

/**
 * Browser half of the double-submit guard: sending the same data from the same page reuses its key,
 * and the server saves each key once. Keys live in sessionStorage because a lost response replaces
 * the form with the error page, and the user comes back and types the same data again.
 */
export class SubmitKey {
	private slot = '';

	keyFor(data: unknown): string {
		this.slot = `submit:${location.pathname}:${JSON.stringify(data)}`;
		const key = sessionStorage.getItem(this.slot) ?? crypto.randomUUID();
		sessionStorage.setItem(this.slot, key);
		return key;
	}

	/** The user knows how it ended: the same data sent again is a new operation. */
	release(): void {
		if (this.slot) sessionStorage.removeItem(this.slot);
	}

	attach(formData: FormData): void {
		// `repeat` only answers a question about the same purchase; the photo is not kept in its draft.
		const data = [...formData].filter(([name]) => name !== 'repeat' && name !== 'receiptImage');
		formData.set('submitKey', this.keyFor(data));
	}

	/**
	 * A rejected submit never used its key and after `error` nobody knows, so both keep it.
	 * 409 told the user what happened, except for the "is this purchase repeated?" question.
	 */
	settle(result: { type: string; status?: number; data?: Record<string, unknown> }): void {
		if (result.type === 'error') return;
		if (result.type === 'failure' && (result.status !== 409 || result.data?.repeated)) return;
		this.release();
	}
}
