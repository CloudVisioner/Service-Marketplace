/**
 * Login attempt limit (task 7C), tested through the real GraphQL API, plus the limiter itself with a fake clock.
 * Runs only on a database whose name ends with "_test" (it DROPS that database). Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request = require('supertest');
import * as mongoose from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module';
import { createValidationPipe } from '../src/validation-pipe';
import { getMongoConfig } from '../src/database/mongo-config';
import UserSchema from '../src/schemas/User.model';
import {
	AttemptLimiter,
	loginLimiter,
	LOGIN_WINDOW_MS,
	MAX_FAILED_PER_ACCOUNT,
	MAX_FAILED_PER_IP,
	TOO_MANY_LOGINS,
} from '../src/libs/security';

const PASSWORD = 'Test1234';
let app: INestApplication;
let conn: mongoose.Connection;

const LOGIN = `mutation($i:LoginInput!){login(input:$i){accessToken}}`;
const ADMIN_LOGIN = `mutation($i:AdminLoginInput!){adminLogin(input:$i){token}}`;
const login = async (userNick: string, userPassword: string) =>
	(await request(app.getHttpServer()).post('/graphql').send({ query: LOGIN, variables: { i: { userNick, userPassword } } })).body;
const adminLogin = async (userEmail: string, password: string) =>
	(await request(app.getHttpServer()).post('/graphql').send({ query: ADMIN_LOGIN, variables: { i: { userEmail, password } } })).body;

beforeAll(async () => {
	const { dbName, uri } = getMongoConfig();
	if (!dbName.endsWith('_test')) throw new Error(`Refusing to run: database "${dbName}" does not end with _test.`);
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	const User = conn.model('User', UserSchema) as mongoose.Model<any>;
	const hash = await bcrypt.hash(PASSWORD, 4);
	const base = { userPassword: hash, userStatus: 'ACTIVE', userAuthType: 'EMAIL', userTotalServiceRequests: 0, userTotalQuotes: 0, userOrgCount: 0 };
	for (const nick of ['limA', 'limB', 'limC']) {
		await User.create({ ...base, userNick: nick, userEmail: `${nick}@test.test`, userRole: 'BUYER' });
	}
	await User.create({ ...base, userNick: 'limAdmin', userEmail: 'limadmin@test.test', userRole: 'ADMIN' });

	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	app = moduleRef.createNestApplication();
	app.useGlobalPipes(createValidationPipe());
	await app.init();
}, 120000);

beforeEach(() => loginLimiter.reset());

afterAll(async () => {
	await app?.close();
	await conn?.close();
});

describe('login attempt limit', () => {
	it(`locks an account after ${MAX_FAILED_PER_ACCOUNT} wrong passwords, even for the right password`, async () => {
		for (let i = 0; i < MAX_FAILED_PER_ACCOUNT; i++) {
			const r = await login('limA', 'Wrong1234');
			expect(r.errors?.[0].message).not.toBe(TOO_MANY_LOGINS); // a normal "wrong password" answer
		}
		const locked = await login('limA', PASSWORD);
		expect(locked.data?.login?.accessToken).toBeUndefined();
		expect(locked.errors?.[0].message).toBe(TOO_MANY_LOGINS);
	});

	it('the count is per account: another user can still log in', async () => {
		for (let i = 0; i < MAX_FAILED_PER_ACCOUNT; i++) await login('limA', 'Wrong1234');
		const other = await login('limB', PASSWORD);
		expect(other.errors).toBeUndefined();
		expect(other.data.login.accessToken).toBeTruthy();
	});

	it('nick spelling does not give extra tries (LIMA = limA)', async () => {
		for (let i = 0; i < MAX_FAILED_PER_ACCOUNT; i++) await login(i % 2 ? 'LIMA' : 'limA', 'Wrong1234');
		expect((await login('limA', PASSWORD)).errors?.[0].message).toBe(TOO_MANY_LOGINS);
	});

	it('a good login clears the count of that account', async () => {
		for (let i = 0; i < MAX_FAILED_PER_ACCOUNT - 1; i++) await login('limC', 'Wrong1234');
		expect((await login('limC', PASSWORD)).errors).toBeUndefined();
		expect(loginLimiter.count('user:limc')).toBe(0);
		for (let i = 0; i < MAX_FAILED_PER_ACCOUNT - 1; i++) await login('limC', 'Wrong1234');
		expect((await login('limC', PASSWORD)).errors).toBeUndefined(); // still not locked
	});

	it('also guesses for a nick that does not exist are counted', async () => {
		for (let i = 0; i < MAX_FAILED_PER_ACCOUNT; i++) await login('nobody-here', 'Wrong1234');
		expect((await login('nobody-here', 'Wrong1234')).errors?.[0].message).toBe(TOO_MANY_LOGINS);
	});

	it('the admin login has the same limit (by email)', async () => {
		for (let i = 0; i < MAX_FAILED_PER_ACCOUNT; i++) {
			expect((await adminLogin('limadmin@test.test', 'Wrong1234')).errors?.[0].message).not.toBe(TOO_MANY_LOGINS);
		}
		const locked = await adminLogin('limadmin@test.test', PASSWORD);
		expect(locked.data?.adminLogin).toBeFalsy();
		expect(locked.errors?.[0].message).toBe(TOO_MANY_LOGINS);
		// the normal user login is a separate count
		expect((await login('limA', PASSWORD)).errors).toBeUndefined();
	});

	it('one IP that tries many different accounts is stopped too', async () => {
		for (let i = 0; i < MAX_FAILED_PER_IP; i++) await login(`guess-${i}`, 'Wrong1234'); // supertest always comes from the same IP
		const r = await login('limB', PASSWORD);
		expect(r.errors?.[0].message).toBe(TOO_MANY_LOGINS);
	}, 60000);
});

describe('AttemptLimiter (fake clock)', () => {
	it('forgets failures after the time window', () => {
		let now = 1_000_000;
		const l = new AttemptLimiter(LOGIN_WINDOW_MS, () => now);
		for (let i = 0; i < 3; i++) l.fail(['k']);
		expect(() => l.assertAllowed([['k', 3]])).toThrow(TOO_MANY_LOGINS);
		now += LOGIN_WINDOW_MS - 1;
		expect(() => l.assertAllowed([['k', 3]])).toThrow();
		now += 2;
		expect(() => l.assertAllowed([['k', 3]])).not.toThrow();
		expect(l.count('k')).toBe(0);
	});
});
