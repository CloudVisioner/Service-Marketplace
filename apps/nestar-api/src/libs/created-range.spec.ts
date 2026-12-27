import { createdRange } from './created-range';

const now = new Date('2027-01-10T12:00:00Z');

describe('createdRange', () => {
	it('returns nothing when no date was sent', () => {
		expect(createdRange(undefined, now)).toBeUndefined();
		expect(createdRange({}, now)).toBeUndefined();
	});
	it('builds the condition from one or two dates', () => {
		expect(createdRange({ createdAtFrom: '2027-01-01T00:00:00Z' }, now)).toEqual({ $gte: new Date('2027-01-01T00:00:00Z') });
		expect(createdRange({ createdAtTo: '2027-01-10T23:59:59Z' }, now)).toEqual({ $lte: new Date('2027-01-10T23:59:59Z') });
	});
	it('refuses invalid, 5-digit year, too old and future dates', () => {
		expect(() => createdRange({ createdAtFrom: 'abc' }, now)).toThrow('not a valid date');
		expect(() => createdRange({ createdAtFrom: new Date('+022222-01-01T00:00:00Z') }, now)).toThrow('not a valid date');
		expect(() => createdRange({ createdAtFrom: '1990-01-01T00:00:00Z' }, now)).toThrow('before 2000');
		expect(() => createdRange({ createdAtTo: '2027-02-01T00:00:00Z' }, now)).toThrow('in the future');
	});
});
