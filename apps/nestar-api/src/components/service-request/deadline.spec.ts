import { assertValidDeadline } from './deadline';

describe('assertValidDeadline', () => {
	const now = new Date('2026-12-26T10:00:00Z');
	it('accepts today and dates within 2 years', () => {
		expect(() => assertValidDeadline('2026-12-26', now)).not.toThrow();
		expect(() => assertValidDeadline('2027-02-15', now)).not.toThrow();
		expect(() => assertValidDeadline('2028-12-26', now)).not.toThrow();
	});
	it('rejects past, too far and invalid dates', () => {
		expect(() => assertValidDeadline('2026-12-25', now)).toThrow('past');
		expect(() => assertValidDeadline('2122-11-21', now)).toThrow('2 years');
		expect(() => assertValidDeadline('nope', now)).toThrow('valid');
	});
});
