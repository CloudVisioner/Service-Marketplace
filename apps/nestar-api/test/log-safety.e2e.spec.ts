/**
 * The server log must never hold a password or a login token. Runs the real app and records everything it prints.
 * Runs only on a database whose name ends with "_test" (it DROPS that database). Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication, Logger } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import * as express from 'express';
import request = require('supertest');
import * as mongoose from 'mongoose';
import { AppModule } from '../src/app.module';
import { createValidationPipe } from '../src/validation-pipe';
import { getMongoConfig } from '../src/database/mongo-config';
import { LoggingInterceptor } from '../src/libs/interceptor/Logging.interceptor';

const PASSWORD = 'Zq7secretpw';
let app: INestApplication;
let conn: mongoose.Connection;
let printed: string[] = [];

const post = (body: any) => request(app.getHttpServer()).post('/graphql').set('Content-Type', 'application/json').send(body);
const LOGIN = 'mutation Login($input: LoginInput!) { login(input: $input) { accessToken } }';
const SIGNUP = 'mutation S($input: SignupInput!) { signup(input: $input) { accessToken } }';
const signupInput = { userEmail: 'log@x.test', userNick: 'logger1', userPassword: PASSWORD, userRole: 'BUYER' };
const expectClean = () => {
	const all = printed.join('\n');
	expect(all).not.toContain('Zq7');
	expect(all).not.toContain('eyJ'); // start of every JWT
};

beforeAll(async () => {
	const { uri, dbName } = getMongoConfig();
	if (!dbName.endsWith('_test')) throw new Error('Refusing to run: database name must end with _test');
	const record = (...args: any[]) => void printed.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
	for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) jest.spyOn(console, name).mockImplementation(record);
	for (const name of ['log', 'warn', 'error', 'debug', 'verbose'] as const) jest.spyOn(Logger.prototype, name).mockImplementation(record);

	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	// The same request handling as main.ts.
	app = moduleRef.createNestApplication({ bodyParser: false });
	app.use(express.json({ limit: '50mb' }));
	app.use(express.urlencoded({ limit: '50mb', extended: true }));
	app.useGlobalPipes(createValidationPipe());
	app.useGlobalInterceptors(new LoggingInterceptor());
	app.useWebSocketAdapter(new WsAdapter(app));
	app.getHttpAdapter().getInstance().set('env', 'production'); // Express prints errors in every env but "test"
	await app.init();
});

afterAll(async () => {
	await app.close();
	await conn.dropDatabase();
	await conn.close();
	jest.restoreAllMocks();
});

beforeEach(() => (printed = []));

it('sign-up and login: no token in the log', async () => {
	const signup = await post({ operationName: 'S', variables: { input: signupInput }, query: SIGNUP });
	expect(signup.body.data.signup.accessToken).toBeTruthy();
	const login = await post({ variables: { input: { userPassword: PASSWORD, userNick: 'logger1' } }, query: LOGIN });
	expect(login.body.data.login.accessToken).toBeTruthy();
	expectClean();
});

it('a password written inside the query is not logged', async () => {
	await post({ query: `mutation{login(input:{userPassword:"${PASSWORD}",userNick:"logger1"}){accessToken}}` });
	expectClean();
});

it('an input with an unknown field does not put the whole input in the log', async () => {
	const res = await post({ query: SIGNUP, variables: { input: { ...signupInput, extra: 1 } } });
	expect(res.body.errors).toBeTruthy();
	expectClean();
});

it('a password of the wrong type is not echoed into the log', async () => {
	const res = await post({ query: LOGIN, variables: { input: { userNick: 'logger1', userPassword: { Zq7secretpw: true } } } });
	expect(res.body.errors).toBeTruthy();
	expectClean();
});

it('a request body that is not valid JSON is refused without being logged', async () => {
	const errors = jest.spyOn(process.stderr, 'write');
	const res = await post(`{"variables":{"userPassword": ${PASSWORD}}}`);
	expect(res.status).toBe(400);
	await new Promise((done) => setTimeout(done, 100));
	printed.push(...errors.mock.calls.map((c) => String(c[0])));
	expectClean();
});
