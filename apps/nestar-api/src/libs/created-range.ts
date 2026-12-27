import { BadRequestException } from '@nestjs/common';

const FIRST_YEAR = 2000;
/** The page sends the END of the user's "today", which can be almost two days ahead in UTC terms. */
const AHEAD = 2 * 86400000;

/** The admin "created between" filter. Returns the Mongo condition, or undefined if no date was sent. */
export function createdRange(
	search: { createdAtFrom?: Date | string; createdAtTo?: Date | string } | undefined,
	now: Date = new Date(),
): { $gte?: Date; $lte?: Date } | undefined {
	const read = (value: Date | string | undefined): Date | undefined => {
		if (value === undefined || value === null) return undefined;
		const d = new Date(value);
		if (Number.isNaN(d.getTime()) || d.getUTCFullYear() > 9999) throw new BadRequestException('The filter date is not a valid date.');
		if (d.getUTCFullYear() < FIRST_YEAR - 1) throw new BadRequestException(`The filter date cannot be before ${FIRST_YEAR}.`);
		if (d.getTime() > now.getTime() + AHEAD) throw new BadRequestException('The filter date cannot be in the future.');
		return d;
	};
	const from = read(search?.createdAtFrom);
	const to = read(search?.createdAtTo);
	if (!from && !to) return undefined;
	return { ...(from && { $gte: from }), ...(to && { $lte: to }) };
}
