import { assertValidQuoteExpiry } from './valid-until';

const now = new Date('2027-01-10T12:00:00Z');
const check = (value: any, deadline?: any) => () => assertValidQuoteExpiry(value, deadline, now);

describe('assertValidQuoteExpiry', () => {
	it('refuses a value that is not a date', () => {
		expect(check('not-a-date')).toThrow('not a valid date');
		expect(check('22222-01-01T00:00:00Z')).toThrow('not a valid date');
		expect(check(new Date('+022222-01-01T00:00:00Z'))).toThrow('not a valid date');
	});
	it('refuses the past and "now"', () => {
		expect(check('2027-01-09T12:00:00Z')).toThrow('in the future');
		expect(check(now)).toThrow('in the future');
	});
	it('refuses more than 90 days ahead', () => {
		expect(check('2027-04-10T12:00:00Z')).not.toThrow(); // exactly 90 days
		expect(check('2027-04-10T12:00:01Z')).toThrow('90 days');
		expect(check('2027-04-10T12:00:01Z', '2027-12-31T00:00:00Z')).toThrow('90 days');
	});
	it('refuses a date after the deadline day, but allows the whole deadline day', () => {
		const deadline = '2027-01-20T00:00:00Z';
		expect(check('2027-01-20T23:59:59Z', deadline)).not.toThrow();
		expect(check('2027-01-21T00:00:00Z', deadline)).toThrow("request's deadline (2027-01-20)");
		expect(check('2027-01-11T00:00:00Z', '2027-01-09T00:00:00Z')).toThrow("request's deadline");
	});
});
