import { schema, type Tx } from './db';
import { BusinessError } from './catalog';
import { isUuid } from '$lib/checkout-guards';
import { ALREADY_SAVED } from '$lib/submit-key';

/**
 * Server half of the double-submit guard. Call it first inside the transaction that writes: a
 * concurrent twin waits on the primary key, and a rolled back attempt frees it for the retry.
 * No key (a tab from an older build) means no guard.
 * ponytail: rows are never deleted; purge by createdAt if the table ever matters.
 */
export async function claimSubmitKey(tx: Tx, key: unknown): Promise<void> {
	if (typeof key !== 'string' || !isUuid(key)) return;
	const claimed = await tx.insert(schema.submitKeys).values({ key }).onConflictDoNothing().returning();
	if (claimed.length === 0) throw new BusinessError(ALREADY_SAVED, 409, 'ALREADY_SAVED');
}
