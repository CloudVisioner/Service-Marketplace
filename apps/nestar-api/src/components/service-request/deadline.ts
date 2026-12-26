import { BadRequestException } from '@nestjs/common';

export const MAX_DEADLINE_YEARS = 2;

/** Deadline must be today or later, and at most 2 years ahead. Day-level check (UTC). */
export function assertValidDeadline(value: Date | string, now: Date = new Date()): void {
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) throw new BadRequestException('Deadline is not a valid date.');
	const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
	const max = new Date(today);
	max.setUTCFullYear(max.getUTCFullYear() + MAX_DEADLINE_YEARS);
	if (d < today) throw new BadRequestException('Deadline cannot be in the past.');
	if (d > max) throw new BadRequestException(`Deadline cannot be more than ${MAX_DEADLINE_YEARS} years ahead.`);
}
