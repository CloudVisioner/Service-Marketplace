/**
 * Production settings (task 7C): CORS only for our frontend, GraphQL playground and introspection off.
 * The app is started with NODE_ENV=production. The database is still the local test one (MONGO_PROD is pointed at it
 * for this file only), so nothing real is touched. Runs only on a database whose name ends with "_test".
 * Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';

const FRONTEND = 'https://app.example.test';
const savedEnv = { ...process.env };
let app: INestApplication;

beforeAll(async () => {
	const dev = process.env.MONGO_DEV || '';
	if (!/\/[^/?]*_test(\?|$)/.test(dev)) throw new Error('Refusing to run: MONGO_DEV is not a *_test database.');
	process.env.NODE_ENV = 'production';
	process.env.MONGO_PROD = dev; // local test database only
	process.env.FRONTEND_URL = FRONTEND;

	// Import AFTER the environment is set: the GraphQL settings are read when the module loads.
	const { AppModule } = await import('../src/app.module');
	const { configureSecurity } = await import('../src/libs/security');
	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	app = moduleRef.createNestApplication();
	configureSecurity(app); // the same function main.ts calls
	await app.init();
}, 120000);

afterAll(async () => {
	await app?.close();
	process.env = savedEnv;
});

const post = (origin?: string) => {
	const r = request(app.getHttpServer()).post('/graphql').set('Content-Type', 'application/json');
	return origin ? r.set('Origin', origin) : r;
};

describe('production: CORS', () => {
	it('answers our frontend with its address (and credentials)', async () => {
		const res = await post(FRONTEND).send({ query: '{__typename}' });
		expect(res.headers['access-control-allow-origin']).toBe(FRONTEND);
		expect(res.headers['access-control-allow-credentials']).toBe('true');
	});
	it('does not allow any other website', async () => {
		for (const origin of ['https://evil.example', 'http://localhost:3001', 'https://app.example.test.evil.com', 'null']) {
			const res = await post(origin).send({ query: '{__typename}' });
			expect(res.headers['access-control-allow-origin']).toBeUndefined();
		}
	});
	it('the preflight request is refused for another website', async () => {
		const res = await request(app.getHttpServer())
			.options('/graphql')
			.set('Origin', 'https://evil.example')
			.set('Access-Control-Request-Method', 'POST');
		expect(res.headers['access-control-allow-origin']).toBeUndefined();
	});
	it('does not send the x-powered-by header', async () => {
		const res = await post(FRONTEND).send({ query: '{__typename}' });
		expect(res.headers['x-powered-by']).toBeUndefined();
	});
});

describe('production: GraphQL page', () => {
	it('shows no playground page', async () => {
		const res = await request(app.getHttpServer()).get('/graphql').set('Accept', 'text/html');
		expect(res.text).not.toMatch(/playground/i);
		expect(res.text).not.toMatch(/apollo sandbox|embeddable-sandbox/i);
	});
	it('does not answer introspection questions', async () => {
		const res = await post().send({ query: '{ __schema { types { name } } }' });
		expect(res.body.data?.__schema).toBeUndefined();
		expect(res.body.errors?.length).toBeGreaterThan(0);
	});
	it('normal queries still work', async () => {
		const res = await post(FRONTEND).send({ query: '{__typename}' });
		expect(res.body.data.__typename).toBe('Query');
	});
});

describe('production: FRONTEND_URL is required', () => {
	it('stops with a clear message when it is missing, and understands a list', async () => {
		const { getAllowedOrigins } = await import('../src/libs/security');
		process.env.FRONTEND_URL = '';
		expect(() => getAllowedOrigins()).toThrow(/FRONTEND_URL is not set/);
		process.env.FRONTEND_URL = ' https://a.test/ , https://b.test ';
		expect(getAllowedOrigins()).toEqual(['https://a.test', 'https://b.test']);
		process.env.NODE_ENV = 'development';
		process.env.FRONTEND_URL = '';
		expect(getAllowedOrigins()).toEqual(['http://localhost:3001']); // local default, not "everything"
		process.env.NODE_ENV = 'production';
	});
});
