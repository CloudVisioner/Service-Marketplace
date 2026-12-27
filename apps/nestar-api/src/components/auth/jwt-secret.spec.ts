import { getJwtSecret } from './jwt-secret';

describe('getJwtSecret', () => {
	const before = process.env.SECRET_TOKEN;
	afterAll(() => {
		if (before === undefined) delete process.env.SECRET_TOKEN;
		else process.env.SECRET_TOKEN = before;
	});

	it('returns the configured secret', () => {
		process.env.SECRET_TOKEN = 'test-secret';
		expect(getJwtSecret()).toBe('test-secret');
	});

	it.each([undefined, '', '   '])('refuses %p', (value) => {
		if (value === undefined) delete process.env.SECRET_TOKEN;
		else process.env.SECRET_TOKEN = value;
		expect(() => getJwtSecret()).toThrow('SECRET_TOKEN is not set');
	});
});
