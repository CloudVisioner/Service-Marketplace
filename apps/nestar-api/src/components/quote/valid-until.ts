/** Checks the 'valid until' date a provider puts on a quote. */
import { BadRequestException } from '@nestjs/common';

export const MAX_QUOTE_VALID_DAYS = 90;
const DAY = 86400000;

/**
 * A quote's valid-until date: a real date, in the future, at most 90 days ahead,
 * and not after the request's deadline day (deadlines are stored as a UTC day).
 */
export function assertValidQuoteExpiry(value: Date | string, deadline?: Date | string | null, now: Date = new Date()): void {
	const d = new Date(value);
	if (Number.isNaN(d.getTime()) || d.getUTCFullYear() > 9999) throw new BadRequestException('The valid-until date is not a valid date.');
	if (d <= now) throw new BadRequestException('The valid-until date must be in the future.');
	if (d.getTime() > now.getTime() + MAX_QUOTE_VALID_DAYS * DAY) {
		throw new BadRequestException(`The valid-until date cannot be more than ${MAX_QUOTE_VALID_DAYS} days ahead.`);
	}
	if (!deadline) return;
	const end = new Date(deadline);
	if (Number.isNaN(end.getTime())) return;
	end.setUTCHours(23, 59, 59, 999);
	if (d > end) {
		throw new BadRequestException(`The valid-until date cannot be after the request's deadline (${end.toISOString().slice(0, 10)}).`);
	}
}
