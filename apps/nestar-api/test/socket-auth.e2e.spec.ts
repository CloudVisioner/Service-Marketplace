/**
 * Websocket login (task 7B): the login token is sent in the FIRST MESSAGE, never in the URL.
 * No valid token within 5 seconds = the server closes the connection (code 4401).
 *
 * Runs only on a database whose name ends with "_test" (it DROPS that database). Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import * as request from 'supertest';
import * as mongoose from 'mongoose';
import * as bcrypt from 'bcryptjs';
import * as WebSocket from 'ws';
import { AppModule } from '../src/app.module';
import { createValidationPipe } from '../src/validation-pipe';
import { getMongoConfig } from '../src/database/mongo-config';
import UserSchema from '../src/schemas/User.model';
import { SocketGateway, WS_AUTH_TIMEOUT_MS, WS_CLOSE_UNAUTHORIZED } from '../src/socket/socket.gateway';

const PASSWORD = 'Test1234';
let app: INestApplication;
let conn: mongoose.Connection;
let baseUrl: string;
const token: Record<string, string> = {};
const userIds: Record<string, string> = {};
const sockets: WebSocket[] = [];

interface Client {
	ws: WebSocket;
	events: any[];
	closed: Promise<number>;
}

/** Opens a websocket. `url` is the full address; nothing is sent until the test sends it. */
function connect(url = baseUrl): Promise<Client> {
	return new Promise((resolve, reject) => {
		const ws = new WebSocket(url);
		sockets.push(ws);
		const events: any[] = [];
		const closed = new Promise<number>((res) => ws.on('close', (code) => res(code)));
		ws.on('message', (raw) => events.push(JSON.parse(raw.toString())));
		ws.on('error', reject);
		ws.on('open', () => resolve({ ws, events, closed }));
	});
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn: () => boolean, ms = 3000) => {
	const end = Date.now() + ms;
	while (!fn() && Date.now() < end) await sleep(25);
	return fn();
};
const send = (c: Client, event: string, data: unknown) => c.ws.send(JSON.stringify({ event, data }));
const has = (c: Client, event: string) => c.events.some((e) => e.event === event);
const isOpen = (c: Client) => c.ws.readyState === WebSocket.OPEN;

/** A logged-in connection (token sent in the first message). */
async function login(nick: string): Promise<Client> {
	const c = await connect();
	send(c, 'auth', token[nick]);
	expect(await waitFor(() => has(c, 'authenticated'))).toBe(true);
	return c;
}

beforeAll(async () => {
	const { dbName, uri } = getMongoConfig();
	if (!dbName.endsWith('_test')) {
		throw new Error(`Refusing to run: database "${dbName}" does not end with _test.`);
	}
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	const User = conn.model('User', UserSchema) as mongoose.Model<any>;
	const hash = await bcrypt.hash(PASSWORD, 4);
	for (const nick of ['wsA', 'wsB']) {
		const _id = new mongoose.Types.ObjectId();
		userIds[nick] = _id.toString();
		await User.create({
			_id, userNick: nick, userEmail: `${nick}@test.test`, userPassword: hash, userRole: 'BUYER', userStatus: 'ACTIVE',
			userAuthType: 'EMAIL', userTotalServiceRequests: 0, userTotalQuotes: 0, userOrgCount: 0,
		});
	}

	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	app = moduleRef.createNestApplication();
	app.useGlobalPipes(createValidationPipe());
	app.useWebSocketAdapter(new WsAdapter(app)); // same as main.ts
	await app.listen(0);
	const httpServer = app.getHttpServer();
	const port = httpServer.address().port;
	baseUrl = `ws://127.0.0.1:${port}`;

	for (const nick of ['wsA', 'wsB']) {
		const r = await request(httpServer)
			.post('/graphql')
			.send({ query: `mutation($i:LoginInput!){login(input:$i){accessToken}}`, variables: { i: { userNick: nick, userPassword: PASSWORD } } });
		token[nick] = r.body.data?.login?.accessToken;
	}
}, 120000);

afterAll(async () => {
	sockets.forEach((s) => s.terminate());
	await app?.close();
	await conn?.close();
});

describe('websocket login', () => {
	it('closes a connection that sends no valid token within 5 seconds (also when the token is only in the URL)', async () => {
		expect(WS_AUTH_TIMEOUT_MS).toBe(5000);
		const noToken = await connect();
		const tokenInUrl = await connect(`${baseUrl}/?token=${encodeURIComponent(token.wsA)}`); // the old way: must NOT log in
		const loggedIn = await login('wsA');
		const started = Date.now();

		await sleep(4000);
		expect(isOpen(noToken)).toBe(true); // still inside the 5 seconds
		expect(isOpen(loggedIn)).toBe(true);

		expect(await noToken.closed).toBe(WS_CLOSE_UNAUTHORIZED);
		expect(await tokenInUrl.closed).toBe(WS_CLOSE_UNAUTHORIZED);
		expect(Date.now() - started).toBeGreaterThanOrEqual(900);
		expect(tokenInUrl.events).toEqual([]); // got nothing: no 'authenticated', no history
		await sleep(300);
		expect(isOpen(loggedIn)).toBe(true); // a logged-in connection is not closed by the timer
	}, 20000);

	it('closes at once on a wrong, empty or damaged token', async () => {
		for (const bad of ['not-a-token', '', 123, null, token.wsA.slice(0, -3) + 'xxx']) {
			const c = await connect();
			send(c, 'auth', bad);
			expect(await c.closed).toBe(WS_CLOSE_UNAUTHORIZED);
			expect(has(c, 'authenticated')).toBe(false);
		}
	});

	it('a token for a user that does not exist is refused', async () => {
		await conn.collection('users').deleteOne({ userNick: 'wsB' });
		const c = await connect();
		send(c, 'auth', token.wsB);
		expect(await c.closed).toBe(WS_CLOSE_UNAUTHORIZED);
		const User = conn.model('User', UserSchema) as mongoose.Model<any>;
		await User.create({
			_id: userIds.wsB, userNick: 'wsB', userEmail: 'wsB@test.test', userPassword: 'x', userRole: 'BUYER', userStatus: 'ACTIVE',
			userAuthType: 'EMAIL', userTotalServiceRequests: 0, userTotalQuotes: 0, userOrgCount: 0,
		});
	});
});

describe('chat still works after the new login', () => {
	it('logged-in users get each other\'s messages; late joiners get the history', async () => {
		const a = await login('wsA');
		const b = await login('wsB');
		send(a, 'message', 'hello from A');
		expect(await waitFor(() => b.events.some((e) => e.event === 'message' && e.text === 'hello from A'))).toBe(true);
		expect(await waitFor(() => a.events.some((e) => e.event === 'message' && e.text === 'hello from A'))).toBe(true);
		expect(b.events.find((e) => e.event === 'info' && e.action === 'joined')).toBeTruthy();

		const late = await login('wsB');
		expect(await waitFor(() => late.events.some((e) => e.event === 'getMessages'))).toBe(true);
		const history = late.events.find((e) => e.event === 'getMessages');
		expect(history.list.map((m: any) => m.text)).toContain('hello from A');
	});

	it('a connection that is not logged in cannot chat, and hears nothing', async () => {
		const guest = await connect();
		const a = await login('wsA');
		send(guest, 'message', 'guest spam');
		send(a, 'message', 'secret-ish message');
		await sleep(400);
		expect(a.events.some((e) => e.text === 'guest spam')).toBe(false);
		expect(guest.events.some((e) => e.event === 'message')).toBe(false); // no broadcast to a guest
		expect(guest.events.some((e) => e.event === 'info')).toBe(false);
		guest.ws.close();
	});

	it('a second auth message on the same connection does nothing', async () => {
		const a = await login('wsA');
		const before = a.events.filter((e) => e.event === 'authenticated').length;
		send(a, 'auth', 'garbage');
		await sleep(300);
		expect(isOpen(a)).toBe(true);
		expect(a.events.filter((e) => e.event === 'authenticated').length).toBe(before);
	});

	it('live notifications reach only the right logged-in user', async () => {
		const a = await login('wsA');
		const b = await login('wsB');
		const guest = await connect();
		app.get(SocketGateway).emitNotification(userIds.wsA, {
			_id: 'n1', type: 'QUOTE_SENT', message: 'hi', read: false, createdAt: new Date(),
		});
		expect(await waitFor(() => has(a, 'notification'))).toBe(true);
		await sleep(300);
		expect(has(b, 'notification')).toBe(false);
		expect(has(guest, 'notification')).toBe(false);
		guest.ws.close();
	});
});
