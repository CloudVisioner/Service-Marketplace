/**
 * Quote expiry. One rule, used by the API (accept / update) and by the batch app.
 *
 * - A quote expires after its "valid until" date.
 * - If it has no date, it expires 14 days after it was sent (createdAt).
 * - Only PENDING quotes can expire. ACCEPTED, REJECTED, CANCELLED and DELETED quotes are never touched.
 */
export const DEFAULT_QUOTE_VALID_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export const QUOTE_EXPIRED_MESSAGE = 'This quote has expired';

interface ExpiryFields {
	quoteValidUntil?: Date | string | null;
	createdAt?: Date | string | null;
}

/** The moment the quote stops being valid, or null if we cannot tell (no date and no createdAt). */
export function quoteExpiresAt(quote: ExpiryFields, defaultDays: number = DEFAULT_QUOTE_VALID_DAYS): Date | null {
	if (quote.quoteValidUntil) return new Date(quote.quoteValidUntil);
	if (quote.createdAt) return new Date(new Date(quote.createdAt).getTime() + defaultDays * DAY_MS);
	return null;
}

/** True when `now` is after the expiry moment. */
export function isQuoteExpired(quote: ExpiryFields, now: Date = new Date()): boolean {
	const expiresAt = quoteExpiresAt(quote);
	return expiresAt !== null && expiresAt.getTime() < now.getTime();
}

/** Mongo filter for PENDING quotes that have expired. The batch app marks these EXPIRED. */
export function expiredPendingQuotesFilter(now: Date = new Date(), defaultDays: number = DEFAULT_QUOTE_VALID_DAYS) {
	const cutoff = new Date(now.getTime() - defaultDays * DAY_MS);
	return {
		quoteStatus: 'PENDING',
		$or: [
			{ quoteValidUntil: { $lt: now } },
			{ quoteValidUntil: null, createdAt: { $lt: cutoff } }, // null also matches "field missing"
		],
	};
}

/** What the provider and the buyer are told when a quote expires. One text for the batch app and the API. */
export function expiredQuoteNotices(quote: any, job: any, providerName: string) {
	const shared = { type: 'QUOTE_EXPIRED', relatedQuoteId: quote._id, ...(job.isDemo && { isDemo: true }), ...(job.demoSandboxId && { demoSandboxId: job.demoSandboxId }) };
	return [
		{ ...shared, message: `Your quote for "${job.reqTitle}" has expired.`, messageKey: 'QUOTE_EXPIRED_OWN', messageArg: job.reqTitle, senderUserId: job.reqCreatedByUserId, receiverUserId: quote.quoteCreatedByUserId },
		{ ...shared, message: `The quote from ${providerName} for "${job.reqTitle}" has expired.`, messageKey: 'QUOTE_EXPIRED_RECEIVED', messageArg: job.reqTitle, senderUserId: quote.quoteCreatedByUserId, receiverUserId: job.reqCreatedByUserId },
	];
}
