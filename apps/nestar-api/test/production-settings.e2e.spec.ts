/**
 * Production settings (task 7C): CORS only for our frontend, GraphQL playground and introspection off.
 * The app is started with NODE_ENV=production. The database is still the local test one (MONGO_PROD is pointed at it
 * for this file only), so nothing real is touched. Runs only on a database whose name ends with "_test".
 * Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request = require('supertest');
import { WsAdapter } from '@nestjs/platform-ws';
import WebSocket = require('ws');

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
	app.useWebSocketAdapter(new WsAdapter(app));
	await app.listen(0);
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
		process.env.FRONTEND_URL = FRONTEND; // put it back for the next tests
	});
});

const SIGNUP = `mutation($i:SignupInput!){signup(input:$i){accessToken}}`;
const signupFrom = (xff: string, n: number) =>
	post()
		.set('X-Forwarded-For', xff)
		.send({ query: SIGNUP, variables: { i: { userEmail: `nobody${n}@x.test`, userNick: `n${n}`, userPassword: 'short' } } });

describe('production: adminSignup is disabled', () => {
	it('refuses, even when there is no super admin', async () => {
		const res = await post(FRONTEND).send({
			query: `mutation($i:AdminSignupInput!){adminSignup(input:$i){token}}`,
			variables: { i: { userNick: 'boss', userEmail: 'boss@x.test', password: 'Test1234' } },
		});
		expect(res.body.data?.adminSignup).toBeFalsy();
		expect(res.body.errors?.[0].message).toBe('Admin sign-up is disabled.');
	});
});

describe('production: websocket origin', () => {
	const open = (origin?: string) =>
		new Promise<number>((resolve) => {
			const port = (app.getHttpServer().address() as any).port;
			const ws = new WebSocket(`ws://127.0.0.1:${port}`, origin ? { headers: { Origin: origin } } : {});
			ws.on('close', (code) => resolve(code));
			ws.on('error', () => undefined);
			setTimeout(() => { resolve(-1); ws.terminate(); }, 1500); // still open after 1.5 s = accepted
		});
	it('accepts our frontend, closes any other website or a missing origin', async () => {
		expect(await open(FRONTEND)).toBe(-1);
		expect(await open('https://evil.example')).toBe(4403);
		expect(await open(undefined)).toBe(4403);
	});
});

describe('production: real visitor IP behind one Nginx', () => {
	it('uses the entry Nginx added (right end of X-Forwarded-For); what the visitor writes on the left is ignored', async () => {
		const { MAX_SIGNUPS_PER_IP, TOO_MANY_SIGNUPS, signupLimiter } = await import('../src/libs/security');
		signupLimiter.reset();
		// the same real visitor (5.5.5.5) writes a different fake address each time: still one counter
		for (let i = 0; i < MAX_SIGNUPS_PER_IP; i++) await signupFrom(`${i}.${i}.${i}.${i}, 5.5.5.5`, i);
		const blocked = await signupFrom('8.8.8.8, 5.5.5.5', 99);
		expect(blocked.body.errors?.[0].message).toBe(TOO_MANY_SIGNUPS);
		// another real visitor is not affected
		const other = await signupFrom('5.5.5.5, 6.6.6.6', 100);
		expect(other.body.errors?.[0].message).not.toBe(TOO_MANY_SIGNUPS);
	});
	it('the login limit uses the same IP rule', async () => {
		const { MAX_FAILED_PER_IP, TOO_MANY_LOGINS, loginLimiter } = await import('../src/libs/security');
		loginLimiter.reset();
		for (let i = 0; i < MAX_FAILED_PER_IP; i++) loginLimiter.fail(['ip:user:7.7.7.7']);
		const send = (xff: string) =>
			post().set('X-Forwarded-For', xff).send({ query: `mutation($i:LoginInput!){login(input:$i){accessToken}}`, variables: { i: { userNick: 'x', userPassword: 'Wrong1234' } } });
		expect((await send('1.2.3.4, 7.7.7.7')).body.errors?.[0].message).toBe(TOO_MANY_LOGINS);
		expect((await send('7.7.7.7, 7.7.7.8')).body.errors?.[0].message).not.toBe(TOO_MANY_LOGINS); // different real IP
	});
});
