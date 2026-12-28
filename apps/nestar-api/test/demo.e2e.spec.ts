/**
 * Private demo sandboxes, through the real GraphQL API.
 * Runs only on a database whose name ends with "_test" (it DROPS that database). Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import request = require('supertest');
import * as mongoose from 'mongoose';
import { AppModule } from '../src/app.module';
import { createValidationPipe } from '../src/validation-pipe';
import { getMongoConfig } from '../src/database/mongo-config';
import { resetDemoData } from '../src/demo/demo-data';
import { checkSeedTarget } from '../src/demo/seed-target';
import {
	AI_FILLS_PER_SANDBOX,
	MAX_ACTIVE_SANDBOXES,
	MAX_SANDBOXES_PER_IP_PER_DAY,
	MSG_DEMO_AI_USED,
	MSG_DEMO_FULL,
	MSG_DEMO_IP_LIMIT,
	MSG_DEMO_ENDED,
	SANDBOX_COLLECTIONS,
	SANDBOX_MAX_MINUTES,
	cleanupSandboxes,
	deleteSandboxData,
	extendSandbox,
} from '../src/demo/sandbox';
import { BatchService } from '../../nestar-batch/src/batch.service';
import { MSG_NAME_LONE_LETTERS, MSG_NAME_TOO_SHORT } from '../src/libs/names';
import { AuthService } from '../src/components/auth/auth.service';
import { LLM_PROVIDER, LlmRequest } from '../src/components/ai-assistant/llm-provider';
import { aiUserLimiter } from '../src/components/ai-assistant/ai-assistant.service';

let app: INestApplication;
let conn: mongoose.Connection;
const DAY = 86400000;
const MIN = 60000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();
const oid = (id?: any) => new mongoose.Types.ObjectId(id);

async function gql(query: string, variables: any = {}, token?: string) {
	const req = request(app.getHttpServer()).post('/graphql').set('Content-Type', 'application/json');
	if (token) req.set('Authorization', `Bearer ${token}`);
	return (await req.send({ query, variables })).body as { data?: any; errors?: Array<{ message: string }> };
}
async function ok(query: string, variables: any, token?: string) {
	const res = await gql(query, variables, token);
	expect(res.errors?.[0]?.message).toBeUndefined();
	return res.data[Object.keys(res.data)[0]];
}
const error = async (query: string, variables: any, token?: string) => (await gql(query, variables, token)).errors?.[0]?.message ?? '';

const DEMO_LOGIN = 'mutation($r:String!){demoLogin(role:$r){_id accessToken userRole userOrganizationId}}';
type Visitor = { token: string; id: string; orgId: string; sandboxId: string };
async function visit(role: 'BUYER' | 'PROVIDER'): Promise<Visitor> {
	const u = await ok(DEMO_LOGIN, { r: role });
	const stored: any = await conn.collection('users').findOne({ _id: oid(u._id) });
	return { token: u.accessToken, id: u._id, orgId: String(stored.userOrganizationId), sandboxId: stored.demoSandboxId };
}

const JOBS = 'query($i:ServiceRequestInquiry!){getServiceRequests(input:$i){list{_id reqTitle}}}';
const titles = async (token?: string): Promise<string[]> => (await ok(JOBS, { i: { page: 1, limit: 100, search: {} } }, token)).list.map((j: any) => j.reqTitle);
const ORDERS = 'query($i:OrderInquiry!){getMyOrders(input:$i){list{_id orderStatus}}}';
const orders = async (v: Visitor) => (await ok(ORDERS, { i: { page: 1, limit: 100 } }, v.token)).list as Array<{ _id: string; orderStatus: string }>;
const SORTED = 'query($i:ProviderSortInput!){getProvidersSorted(input:$i){list{_id organizationName}}}';
const marketplace = async (token?: string): Promise<string[]> =>
	(await ok(SORTED, { i: { sortBy: 'rating', page: 1, limit: 100 } }, token)).list.map((o: any) => o.organizationName);
const PROFILE = 'query($id:String!){getProviderDetail(orgId:$id){organizationName reviewsCount orgAverageRating orgReviews{comment}}}';
const CREATE_JOB = 'mutation($i:ServiceRequestInput!){createServiceRequest(input:$i){_id}}';
const jobInput = (v: Visitor, title: string) => ({
	i: { reqTitle: title, reqDescription: 'x', reqBuyerOrgId: v.orgId, reqCategory: 'IT_AND_SOFTWARE', reqBudgetRange: '$1', reqDeadline: inDays(10), reqStatus: 'OPEN' },
});
const UPDATE_JOB = 'mutation($i:ServiceRequestUpdate!){updateServiceRequest(input:$i){_id}}';
const CREATE_QUOTE = 'mutation($o:String!,$i:QuoteInput!){createQuote(orgId:$o,input:$i){_id}}';
const NOTES = 'query($i:NotificationInquiry!){getMyNotifications(input:$i){list{message}}}';
const notes = async (v: Visitor) => (await ok(NOTES, { i: { page: 1, limit: 50, search: {} } }, v.token)).list.map((n: any) => n.message) as string[];
const REVIEW = 'mutation($i:RateOrganizationInput!){rateOrganization(input:$i){reviewsCount}}';

/** Every record outside all sandboxes, exactly as stored. */
const outside = () => Promise.all(SANDBOX_COLLECTIONS.map((n) => conn.collection(n).find({ demoSandboxId: null }).sort({ _id: 1 }).toArray()));
const inside = async (sandboxId: string) =>
	(await Promise.all(SANDBOX_COLLECTIONS.map((n) => conn.collection(n).countDocuments({ demoSandboxId: sandboxId })))).reduce((a, b) => a + b, 0);
const statuses = async (name: string, field: string, filter: object) => (await conn.collection(name).distinct(field, filter)).sort();
const batch = () => new BatchService(conn.model('Quote') as any, conn);
const clearRegistry = () => conn.collection('demoSandboxes').deleteMany({});

/** A fake AI, so the test never calls a real one. */
const fakeAi = { generateJson: async (_req: LlmRequest) => ({ text: '{"title":"Website"}', model: 'fake', inputTokens: 1, outputTokens: 1 }) };

beforeAll(async () => {
	process.env.DEMO_MODE = 'true';
	const { uri, dbName } = getMongoConfig();
	if (!dbName.endsWith('_test')) throw new Error(`Refusing to run: "${dbName}" does not end with _test`);
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	const module = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(LLM_PROVIDER).useValue(fakeAi).compile();
	app = module.createNestApplication();
	app.useGlobalPipes(createValidationPipe());
	app.useWebSocketAdapter(new WsAdapter(app));
	await app.listen(0);

	// a real company with a real open job: it must survive everything
	const user = oid(), org = oid(), providerUser = oid();
	const at = new Date('2020-01-01');
	await conn.collection('users').insertMany([
		{ _id: user, userNick: 'realperson', userEmail: 'real@x.test', userRole: 'BUYER', userStatus: 'ACTIVE', userPassword: 'x', userOrganizationId: org },
		{ _id: providerUser, userNick: 'realprov', userEmail: 'rp@x.test', userRole: 'PROVIDER', userStatus: 'ACTIVE', userPassword: 'x' },
	]);
	await conn.collection('organizations').insertOne({ _id: org, organizationName: 'Real Company', orgType: 'BUYER', orgStatus: 'ACTIVE', orgOwnerUserId: user, orgAverageRating: 0 });
	await conn.collection('serviceRequests').insertOne({ reqTitle: 'Real private job', reqStatus: 'OPEN', reqCategory: 'IT_AND_SOFTWARE', reqBuyerOrgId: org, reqCreatedByUserId: user, createdAt: at });
});

afterAll(async () => {
	await conn.dropDatabase();
	await conn.close();
	await app.close();
});

describe('demo template', () => {
	it('is not offered before the shared companies exist', async () => {
		expect((await gql('{demoLoginAvailable}')).data.demoLoginAvailable).toBe(false);
		expect(await error(DEMO_LOGIN, { r: 'BUYER' })).toContain('not available');
		await resetDemoData(conn, 'http://localhost:3001');
		expect((await gql('{demoLoginAvailable}')).data.demoLoginAvailable).toBe(true);
	});

	it('has no shared demo-buyer / demo-provider login, and no demo login for other roles', async () => {
		expect(await conn.collection('users').countDocuments({ userNick: /^demo-/ })).toBe(0);
		expect(await error(DEMO_LOGIN, { r: 'ADMIN' })).toContain('not available');
	});

	it('gives every visitor a new account with requests, quotes and orders in every status', async () => {
		const b1 = await visit('BUYER');
		const p1 = await visit('PROVIDER');
		const b2 = await visit('BUYER');
		expect(new Set([b1.id, p1.id, b2.id]).size).toBe(3);
		expect(await statuses('serviceRequests', 'reqStatus', { reqBuyerOrgId: oid(b1.orgId) })).toEqual(['ACTIVE', 'CANCELLED', 'CLOSED', 'COMPLETED', 'DRAFT', 'OPEN']);
		const steps = ['CANCELLED', 'COMPLETED', 'DELIVERED', 'IN_PROGRESS', 'NEW'];
		expect([...new Set((await orders(b1)).map((o) => o.orderStatus))].sort()).toEqual(steps);
		expect([...new Set((await orders(p1)).map((o) => o.orderStatus))].sort()).toEqual(steps);
		expect(await statuses('quotes', 'quoteStatus', { quoteProviderOrgId: oid(p1.orgId) })).toEqual(['ACCEPTED', 'CANCELLED', 'EXPIRED', 'PENDING', 'REJECTED']);
		const user: any = await conn.collection('users').findOne({ _id: oid(b1.id) });
		expect(user.isDemo).toBe(true);
		const entry: any = await conn.collection('demoSandboxes').findOne({ sandboxId: b1.sandboxId });
		expect(entry.expiresAt.getTime() - entry.createdAt.getTime()).toBe(60 * MIN);
	});
});

describe('switching sides inside one sandbox', () => {
	const SWITCH = 'mutation{demoSwitchRole{_id accessToken userRole}}';
	const switched = async (token: string) => (await ok(SWITCH, {}, token)).accessToken as string;

	it('runs the whole loop with one visitor: post, quote, chat, accept, order steps, review', async () => {
		await clearRegistry();
		const buyer = await visit('BUYER');
		const job = await ok(CREATE_JOB, jobInput(buyer, 'Loop job'), buyer.token);
		const provider = await switched(buyer.token);
		expect(await titles(provider)).toContain('Loop job');
		const org: any = await conn.collection('organizations').findOne({ demoSandboxId: buyer.sandboxId, orgType: 'SERVICE_PROVIDER' });
		const quote = await ok(CREATE_QUOTE, { o: String(org._id), i: { quoteServiceReqId: job._id, quoteMessage: 'ok', quoteAmount: 100, quoteValidUntil: inDays(5) } }, provider);
		const SEND = 'mutation($i:ChatSendInput!){sendChatMessage(input:$i){_id}}';
		await ok(SEND, { i: { quoteId: quote._id, text: 'from provider' } }, provider);
		const back = await switched(provider);
		await ok(SEND, { i: { quoteId: quote._id, text: 'from buyer' } }, back);
		const chat = await ok('query($q:String!){getChatConversation(quoteId:$q){messages{text}}}', { q: quote._id }, back);
		expect(chat.messages.map((m: any) => m.text)).toEqual(['from provider', 'from buyer']);
		const order = (await ok('mutation($id:String!){acceptQuote(quoteId:$id){order{_id}}}', { id: quote._id }, back)).order;
		const step = (name: string, token: string) => ok(`mutation($id:String!){${name}(orderId:$id){orderStatus}}`, { id: order._id }, token);
		await step('startOrder', provider);
		await step('deliverOrder', provider);
		expect((await step('completeOrder', back)).orderStatus).toBe('COMPLETED');
		await ok(REVIEW, { i: { orgId: String(org._id), rating: 5, comment: 'Loop done' } }, back);
		expect(await conn.collection('demoSandboxes').countDocuments({})).toBe(1); // switching makes no new sandbox
	});

	it('works only for demo visitors, and never reaches another sandbox', async () => {
		const a = await visit('BUYER');
		const b = await visit('PROVIDER');
		const other = await ok(SWITCH, {}, a.token);
		const user: any = await conn.collection('users').findOne({ _id: oid(other._id) });
		expect(user.demoSandboxId).toBe(a.sandboxId);
		expect(user.demoSandboxId).not.toBe(b.sandboxId);
		expect(await error(SWITCH, {})).toBeTruthy();
		const real: any = await conn.collection('users').findOne({ userNick: 'realperson' });
		const token = await app.get(AuthService).createUserToken({ ...real, _id: real._id });
		expect(await error(SWITCH, {}, token)).toBeTruthy();
	});
});

describe('sandboxes cannot see or touch each other', () => {
	let a: Visitor, b: Visitor, pa: Visitor, pb: Visitor;
	let jobA: string;

	beforeAll(async () => {
		await clearRegistry();
		a = await visit('BUYER');
		b = await visit('BUYER');
		pa = await visit('PROVIDER');
		pb = await visit('PROVIDER');
		jobA = (await ok(CREATE_JOB, jobInput(a, 'Secret job of visitor A'), a.token))._id;
	});

	it('jobs', async () => {
		expect(await titles(a.token)).toContain('Secret job of visitor A');
		expect(await titles(b.token)).not.toContain('Secret job of visitor A');
		for (const token of [pa.token, pb.token]) {
			const seen = await titles(token);
			expect(seen).not.toContain('Secret job of visitor A');
			expect(seen).not.toContain('Real private job');
		}
		expect((await gql('query($id:String!){getServiceRequest(requestId:$id){_id}}', { id: jobA }, b.token)).errors).toBeDefined();
		expect(await error(UPDATE_JOB, { i: { _id: jobA, reqTitle: 'taken over' } }, b.token)).toBeTruthy();
	});

	it('a provider visitor cannot quote another sandbox job or a real one', async () => {
		const quote = (job: string) => ({ o: pa.orgId, i: { quoteServiceReqId: job, quoteMessage: 'm', quoteAmount: 5, quoteValidUntil: inDays(2) } });
		expect(await error(CREATE_QUOTE, quote(jobA), pa.token)).toBe('Service request not found.');
		const real: any = await conn.collection('serviceRequests').findOne({ reqTitle: 'Real private job' });
		expect(await error(CREATE_QUOTE, quote(String(real._id)), pa.token)).toBe('Service request not found.');
	});

	it('the demo buyer has completed orders waiting for a rating; rating clears them', async () => {
		const v = await visit('BUYER');
		const MINE = 'query($i:OrderInquiry!){getMyOrders(input:$i){list{canRate orderStatus orderProviderOrgId}}}';
		const open = async () => (await ok(MINE, { i: { page: 1, limit: 100 } }, v.token)).list.filter((o: any) => o.canRate);
		const before = await open();
		expect(before).toHaveLength(2);
		expect(before.every((o: any) => o.orderStatus === 'COMPLETED')).toBe(true);
		const profile = (id: string) => ok('query($id:String!){getProviderDetail(orgId:$id){canRate myRating}}', { id }, v.token);
		expect(await profile(before[0].orderProviderOrgId)).toMatchObject({ canRate: true, myRating: null });
		await ok(REVIEW, { i: { orgId: before[0].orderProviderOrgId, rating: 4, comment: 'Fine' } }, v.token);
		expect(await profile(before[0].orderProviderOrgId)).toMatchObject({ canRate: true, myRating: 4 });
		expect(await open()).toHaveLength(1);
		const seller = await visit('PROVIDER');
		expect((await ok(MINE, { i: { page: 1, limit: 100 } }, seller.token)).list.some((o: any) => o.canRate)).toBe(false);
	});

	it('a demo visitor can rate any demo company at once; the review stays in the sandbox', async () => {
		const v = await visit('BUYER');
		const DETAIL = 'query($id:String!){getProviderDetail(orgId:$id){canRate reviewsCount orgReviews{comment authorName}}}';
		const list = await ok('query($i:ProviderSortInput!){getProvidersSorted(input:$i){list{_id organizationName}}}', { i: { sortBy: 'rating', page: 1, limit: 100 } }, v.token);
		const id = list.list.find((o: any) => o.organizationName.startsWith('Jeju'))._id;
		const before = await ok(DETAIL, { id }, v.token);
		expect(before.canRate).toBe(true);
		await ok(REVIEW, { i: { orgId: id, rating: 5, comment: 'Tried in the demo' } }, v.token);
		const after = await ok(DETAIL, { id }, v.token);
		expect(after.reviewsCount).toBe(before.reviewsCount + 1);
		expect(after.orgReviews[0]).toMatchObject({ comment: 'Tried in the demo', authorName: expect.stringContaining('Maru') });
		const other = await visit('BUYER');
		expect((await ok(DETAIL, { id }, other.token)).orgReviews.map((r: any) => r.comment)).not.toContain('Tried in the demo');
	});

	it('orders and other people order ids', async () => {
		const mine = (await orders(a)).map((o) => o._id);
		const theirs = (await orders(b)).map((o) => o._id);
		expect(mine.filter((id) => theirs.includes(id))).toEqual([]);
		expect((await gql('query($id:String!){getOrder(orderId:$id){_id}}', { id: mine[0] }, b.token)).errors).toBeDefined();
	});

	it('marketplace, profiles and anonymous visitors', async () => {
		// by id: both visitors see their own provider as "Haneul Digital Studio", without the code
		const listed = async (token?: string): Promise<string[]> =>
			(await ok(SORTED, { i: { sortBy: 'rating', page: 1, limit: 100 } }, token)).list.map((o: any) => o._id);
		expect(await listed(pa.token)).toContain(pa.orgId);
		expect(await listed(pa.token)).not.toContain(pb.orgId);
		expect(await listed()).not.toContain(pa.orgId);
		expect(await marketplace()).toContain('Dalbit Digital Studio');
		expect((await ok(PROFILE, { id: pa.orgId }, pa.token)).organizationName).toBe('Haneul Digital Studio');
		for (const token of [pb.token, undefined]) expect((await gql(PROFILE, { id: pa.orgId }, token)).errors).toBeDefined();
	});

	it('quotes, accept, chat and notifications stay inside', async () => {
		const quote: any = await conn.collection('quotes').findOne({ demoSandboxId: a.sandboxId, quoteStatus: 'PENDING' });
		const SEND = 'mutation($i:ChatSendInput!){sendChatMessage(input:$i){_id}}';
		await ok(SEND, { i: { quoteId: String(quote._id), text: 'hello partner' } }, a.token);
		expect(await error(SEND, { i: { quoteId: String(quote._id), text: 'intruder' } }, b.token)).toBeTruthy();
		expect(await error('query($q:String!){getChatConversation(quoteId:$q){title}}', { q: String(quote._id) }, b.token)).toBeTruthy();
		await ok('mutation($id:String!){acceptQuote(quoteId:$id){order{_id}}}', { id: String(quote._id) }, a.token);
		expect(await error('mutation($id:String!){rejectQuote(quoteId:$id){quoteStatus}}', { id: String(quote._id) }, b.token)).toBeTruthy();
		const written = await conn.collection('chatMessages').findOne({ text: 'hello partner' });
		expect(written!.demoSandboxId).toBe(a.sandboxId);
		expect(await conn.collection('orders').countDocuments({ orderQuoteId: quote._id, demoSandboxId: a.sandboxId })).toBe(1);
		expect((await notes(b)).length).toBe(1); // only its own template note
	});

	it('a review of a shared company is seen only by its writer and never stored on the company', async () => {
		const shared: any = await conn.collection('organizations').findOne({ organizationName: 'Dalbit Digital Studio' });
		const before = await ok(PROFILE, { id: String(shared._id) }, a.token);
		await ok(REVIEW, { i: { orgId: String(shared._id), rating: 1, comment: 'Only I can read this' } }, a.token);
		const mine = await ok(PROFILE, { id: String(shared._id) }, a.token);
		expect(mine.reviewsCount).toBe(before.reviewsCount + 1);
		expect(mine.orgReviews.map((r: any) => r.comment)).toContain('Only I can read this');
		for (const token of [b.token, undefined]) {
			const other = await ok(PROFILE, { id: String(shared._id) }, token);
			expect(other.reviewsCount).toBe(before.reviewsCount);
			expect(other.orgReviews.map((r: any) => r.comment)).not.toContain('Only I can read this');
		}
		expect(await conn.collection('organizations').findOne({ _id: shared._id })).toEqual(shared);
	});

	it('nothing outside the sandboxes changes, even when a visitor likes a shared company', async () => {
		const before = await outside();
		const shared: any = await conn.collection('organizations').findOne({ organizationName: 'Dalbit Digital Studio' });
		await gql('mutation($id:String!){likeTargetOrganization(orgId:$id){_id}}', { id: String(shared._id) }, b.token);
		await ok(CREATE_JOB, jobInput(b, 'Another visitor job'), b.token);
		expect(await outside()).toEqual(before);
	});

	it('cannot change the login or upload files, but can do the rest', async () => {
		expect(await error('mutation($i:ChangePasswordInput!){changeMyPassword(input:$i)}', { i: { currentPassword: 'abcdef', newPassword: 'abcdefg' } }, a.token)).toContain('demo account');
		expect(await error('mutation($i:UserUpdate!){updateUser(input:$i){_id}}', { i: { _id: a.id, userEmail: 'new@x.test' } }, a.token)).toContain('demo account');
		await ok('mutation{markAllNotificationsAsRead}', {}, a.token);
		await ok('mutation{deleteAllNotifications}', {}, a.token);
		expect((await notes(b)).length).toBe(1);
	});

	it('a real account and an admin see no sandbox records', async () => {
		const s = await ok('mutation($i:SignupInput!){signup(input:$i){accessToken user{_id}}}', { i: { userEmail: 'adm@x.test', userNick: 'boss', userPassword: 'secret123', userRole: 'ADMIN' } });
		expect((await conn.collection('users').findOne({ userNick: 'boss' }))!.userRole).toBe('BUYER'); // nobody becomes admin at signup
		await conn.collection('users').updateOne({ userNick: 'boss' }, { $set: { userRole: 'ADMIN' } });
		const seen = await titles(s.accessToken);
		expect(seen).toContain('Real private job');
		expect(seen).not.toContain('Secret job of visitor A');
		const all = await ok('query($i:GetAllOrdersInput!){getAllOrders(input:$i){list{_id}}}', { i: { page: 1, limit: 100 } }, s.accessToken);
		const sandboxed = await conn.collection('orders').distinct('_id', { demoSandboxId: { $ne: null } });
		expect(all.list.filter((o: any) => sandboxed.map(String).includes(o._id))).toEqual([]);
	});

	it('an old demo token does not get in the way of a real login or sign-up', async () => {
		const s = await ok('mutation($i:SignupInput!){signup(input:$i){accessToken}}', { i: { userEmail: 'n@x.test', userNick: 'newcomer', userPassword: 'secret123', userRole: 'BUYER' } }, a.token);
		expect(s.accessToken).toBeTruthy();
		expect((await conn.collection('users').findOne({ userNick: 'newcomer' }))!.demoSandboxId).toBeUndefined();
		await ok('mutation($i:LoginInput!){login(input:$i){accessToken}}', { i: { userNick: 'newcomer', userPassword: 'secret123' } }, a.token);
	});
});

describe('ending a sandbox', () => {
	it('logout deletes only that sandbox, and the token stops working', async () => {
		await clearRegistry();
		const a = await visit('BUYER');
		const b = await visit('PROVIDER');
		await ok(CREATE_JOB, jobInput(a, 'Gone after logout'), a.token);
		const [restBefore, bBefore] = [await outside(), await inside(b.sandboxId)];
		expect(await inside(a.sandboxId)).toBeGreaterThan(20);
		expect(await ok('mutation{endDemoSandbox}', {}, a.token)).toBe(true);
		expect(await inside(a.sandboxId)).toBe(0);
		expect(await inside(b.sandboxId)).toBe(bBefore);
		expect(await outside()).toEqual(restBefore);
		expect((await gql(ORDERS, { i: { page: 1, limit: 5 } }, a.token)).errors).toBeDefined();
	});

	it('the batch job deletes only expired sandboxes', async () => {
		await clearRegistry();
		const old = await visit('BUYER');
		const fresh = await visit('BUYER');
		await conn.collection('demoSandboxes').updateOne({ sandboxId: old.sandboxId }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
		const [restBefore, freshBefore] = [await outside(), await inside(fresh.sandboxId)];
		expect(await batch().cleanupSandboxes()).toBe(1);
		expect(await inside(old.sandboxId)).toBe(0);
		expect(await inside(fresh.sandboxId)).toBe(freshBefore);
		expect(await outside()).toEqual(restBefore);
	});

	it('never deletes anything for an empty or strange id', async () => {
		const before = await outside();
		for (const id of ['', undefined, null, 'x', { $ne: null }]) await expect(deleteSandboxData(conn, id as any)).rejects.toThrow();
		expect(await outside()).toEqual(before);
	});

	it('the daily reset rebuilds the shared companies and keeps sandboxes and real records', async () => {
		await clearRegistry();
		const v = await visit('BUYER');
		const real = () => Promise.all(SANDBOX_COLLECTIONS.map((n) => conn.collection(n).find({ isDemo: { $ne: true } }).sort({ _id: 1 }).toArray()));
		const [realBefore, mine] = [await real(), await inside(v.sandboxId)];
		expect(await batch().resetDemo()).toBe(true);
		expect(await real()).toEqual(realBefore);
		expect(await inside(v.sandboxId)).toBe(mine);
		expect((await orders(v)).length).toBeGreaterThan(5);
	});
});

describe('a sandbox lives 1 hour, longer while the visitor is active', () => {
	const entry = async (v: Visitor) => (await conn.collection('demoSandboxes').findOne({ sandboxId: v.sandboxId }))!;
	const minutesLeft = async (v: Visitor) => Math.round(((await entry(v)).expiresAt.getTime() - Date.now()) / MIN);
	const age = (v: Visitor, createdAgo: number, left: number) =>
		conn.collection('demoSandboxes').updateOne({ sandboxId: v.sandboxId }, { $set: { createdAt: new Date(Date.now() - createdAgo * MIN), expiresAt: new Date(Date.now() + left * MIN) } });

	it('every change adds 30 minutes, reading does not, and 3 hours is the end', async () => {
		await clearRegistry();
		const v = await visit('BUYER');
		expect(await minutesLeft(v)).toBe(60);
		await titles(v.token);
		await orders(v);
		expect(await minutesLeft(v)).toBe(60);
		await ok(CREATE_JOB, jobInput(v, 'Keeps me alive'), v.token);
		expect(await minutesLeft(v)).toBe(90);
		await ok('mutation{demoSwitchRole{_id}}', {}, v.token);
		expect(await minutesLeft(v)).toBe(120);
		for (let i = 0; i < 5; i++) await ok('mutation{markAllNotificationsAsRead}', {}, v.token);
		const e = await entry(v);
		expect(e.expiresAt.getTime() - e.createdAt.getTime()).toBe(SANDBOX_MAX_MINUTES * MIN);
	});

	it('an expired demo says so everywhere, before any cleanup, and cannot be revived', async () => {
		await clearRegistry();
		const v = await visit('BUYER');
		await age(v, 70, -1);
		expect(await error(ORDERS, { i: { page: 1, limit: 5 } }, v.token)).toBe(MSG_DEMO_ENDED); // needs login
		expect(await error(JOBS, { i: { page: 1, limit: 5, search: {} } }, v.token)).toBe(MSG_DEMO_ENDED); // public page
		expect(await error(CREATE_JOB, jobInput(v, 'Too late'), v.token)).toBe(MSG_DEMO_ENDED);
		await extendSandbox(conn, v.sandboxId);
		expect(await minutesLeft(v)).toBeLessThan(0);
		const res: any = await gql(ORDERS, { i: { page: 1, limit: 5 } }, v.token);
		expect(res.errors[0].extensions.errorCode).toBe('DEMO_ENDED');
		// The demo buttons still work with the old token in the browser.
		expect((await gql('{demoLoginAvailable}', {}, v.token)).data.demoLoginAvailable).toBe(true);
		expect((await gql(DEMO_LOGIN, { r: 'BUYER' }, v.token)).errors).toBeUndefined();
	});

	it('cleanup removes the data, keeps the daily limit entry for a day, and never deletes real records', async () => {
		await clearRegistry();
		const v = await visit('BUYER');
		const w = await visit('PROVIDER');
		await ok(CREATE_JOB, jobInput(v, 'Cleaned later'), v.token);
		for (const n of SANDBOX_COLLECTIONS) expect(await conn.collection(n).countDocuments({ demoSandboxId: v.sandboxId, isDemo: { $ne: true } })).toBe(0);
		// A real record that wrongly carries the sandbox id must survive.
		const wrong = oid();
		await conn.collection('serviceRequests').insertOne({ _id: wrong, reqTitle: 'Real but mislabelled', demoSandboxId: v.sandboxId });
		await age(v, 70, -1);
		const wBefore = await inside(w.sandboxId);
		expect(await cleanupSandboxes(conn)).toBe(1);
		expect(await inside(v.sandboxId)).toBe(1);
		expect(await conn.collection('serviceRequests').countDocuments({ _id: wrong })).toBe(1);
		expect(await inside(w.sandboxId)).toBe(wBefore);
		expect((await entry(v)).purgedAt).toBeTruthy();
		expect(await cleanupSandboxes(conn)).toBe(0);
		expect(await error(ORDERS, { i: { page: 1, limit: 5 } }, v.token)).toBe(MSG_DEMO_ENDED);
		await age(v, 25 * 60, -23 * 60);
		await cleanupSandboxes(conn);
		expect(await conn.collection('demoSandboxes').countDocuments({ sandboxId: v.sandboxId })).toBe(0);
		await conn.collection('serviceRequests').deleteOne({ _id: wrong });
	});
});

describe('limits', () => {
	it('20 sandboxes per IP per day, also after logging out', async () => {
		await clearRegistry();
		const v = await visit('BUYER');
		const entry: any = await conn.collection('demoSandboxes').findOne({ sandboxId: v.sandboxId });
		await ok('mutation{endDemoSandbox}', {}, v.token);
		const more = Array.from({ length: MAX_SANDBOXES_PER_IP_PER_DAY - 1 }, (_, i) => ({ ...entry, _id: oid(), sandboxId: `x${i}`, endedAt: new Date() }));
		await conn.collection('demoSandboxes').insertMany(more);
		expect(await error(DEMO_LOGIN, { r: 'BUYER' })).toBe(MSG_DEMO_IP_LIMIT);
		await conn.collection('demoSandboxes').updateMany({}, { $set: { createdAt: new Date(Date.now() - DAY - 1000) } });
		await ok(DEMO_LOGIN, { r: 'BUYER' });
	});

	it('200 active sandboxes at most', async () => {
		await clearRegistry();
		const full = Array.from({ length: MAX_ACTIVE_SANDBOXES }, (_, i) => ({ sandboxId: `y${i}`, ipHash: `other${i}`, createdAt: new Date(), expiresAt: new Date(Date.now() + DAY), endedAt: null, aiFills: 0 }));
		await conn.collection('demoSandboxes').insertMany(full);
		expect(await error(DEMO_LOGIN, { r: 'BUYER' })).toBe(MSG_DEMO_FULL);
		await conn.collection('demoSandboxes').updateOne({ sandboxId: 'y0' }, { $set: { endedAt: new Date() } });
		await ok(DEMO_LOGIN, { r: 'BUYER' });
		await clearRegistry();
	});

	it('5 AI fills per sandbox', async () => {
		aiUserLimiter.reset();
		const v = await visit('BUYER');
		const FILL = 'mutation($i:AiFillJobFormInput!){aiFillJobForm(input:$i){providersMessage}}';
		const input = { i: { text: 'I need a website for my bakery, budget 3000 dollars' } };
		for (let i = 0; i < AI_FILLS_PER_SANDBOX; i++) await ok(FILL, input, v.token);
		expect(await error(FILL, input, v.token)).toBe(MSG_DEMO_AI_USED);
		const other = await visit('BUYER');
		await ok(FILL, input, other.token);
		const logs = await conn.collection('aiCallLogs').find({ demoSandboxId: v.sandboxId }).toArray();
		expect(logs.length).toBeGreaterThan(0);
	});
});

describe('the demo company code stays hidden', () => {
	const BUYER_ORG = '{getBuyerOrganization{organizationName organizationIndustry organizationLocation organizationDescription}}';
	const SAVE_BUYER = 'mutation($i:BuyerOrganizationInput!){createOrUpdateBuyerOrganization(input:$i){organizationName}}';
	const PROVIDER_ORG = '{getProviderOrganization{_id organizationName}}';
	const SAVE_PROVIDER = 'mutation($i:UpdateProviderOrganizationInput!){updateProviderOrgProf(input:$i){organizationName}}';
	const stored = async (v: Visitor) => (await conn.collection('organizations').findOne({ _id: oid(v.orgId) }))!.organizationName;

	it('is in the database, never in an answer, and survives saving the edit form', async () => {
		await clearRegistry();
		const buyer = await visit('BUYER');
		const code = ` · ${buyer.sandboxId.slice(-6)}`;
		expect(await stored(buyer)).toBe(`Maru Coffee Roasters${code}`);
		const org = (await ok(BUYER_ORG, {}, buyer.token));
		expect(org.organizationName).toBe('Maru Coffee Roasters');
		expect((await marketplace(buyer.token)).join()).not.toContain(' · ');
		expect((await notes(buyer)).join()).not.toContain(code);

		// the form sends back the name it was shown (with stray spaces): no clash with the shared "Maru Coffee Roasters"
		expect((await ok(SAVE_BUYER, { i: { ...org, organizationName: '  Maru   Coffee Roasters ' } }, buyer.token)).organizationName).toBe('Maru Coffee Roasters');
		expect(await stored(buyer)).toBe(`Maru Coffee Roasters${code}`);
		await ok(SAVE_BUYER, { i: { ...org, organizationName: '한빛 커피' } }, buyer.token);
		expect(await stored(buyer)).toBe(`한빛 커피${code}`);
		// one letter plus the hidden code is still one letter
		expect(await error(SAVE_BUYER, { i: { ...org, organizationName: 'a' } }, buyer.token)).toBe(MSG_NAME_TOO_SHORT);
		expect(await error(SAVE_BUYER, { i: { ...org, organizationName: 'ㄹㄴㅇㄹㄴㅇ' } }, buyer.token)).toBe(MSG_NAME_LONE_LETTERS);

		const provider = await visit('PROVIDER');
		const own = await ok(PROVIDER_ORG, {}, provider.token);
		expect(own.organizationName).toBe('Haneul Digital Studio');
		await ok(SAVE_PROVIDER, { i: { organizationId: own._id, organizationName: 'Haneul Digital Studio' } }, provider.token);
		expect(await stored(provider)).toBe(`Haneul Digital Studio · ${provider.sandboxId.slice(-6)}`);

		// the account's name and email end with the sandbox id: hidden, and kept when the profile form sends them back
		const account = () => conn.collection('users').findOne({ _id: oid(provider.id) });
		const me = await ok('{getMyProfile{userNick userEmail}}', {}, provider.token);
		expect(me).toEqual({ userNick: 'demo-provider', userEmail: 'demo-provider@demo.test' });
		await ok('mutation($i:UpdateProviderProfileInput!){updateProviderProfile(input:$i){userNick}}', { i: { providerDisplayName: me.userNick, providerEmail: me.userEmail } }, provider.token);
		expect((await account())!.userNick).toBe(`demo-provider-${provider.sandboxId}`);
		expect((await account())!.userEmail).toBe(`demo-provider-${provider.sandboxId}@demo.test`);
	});
});

describe('seed target guard', () => {
	const local = { hosts: ['mongo:27017'], dbName: 'ServiceMarketplace_dev' };
	const atlas = { hosts: ['cluster0.example.mongodb.net'], dbName: 'ServiceMarketplace' };
	const prodEnv = { NODE_ENV: 'production', FRONTEND_URL: 'https://sme.example.com' };

	it('allows the local _dev database without flags, and nothing else', () => {
		expect(checkSeedTarget([], {}, local)).toBe('local');
		expect(() => checkSeedTarget([], {}, atlas)).toThrow();
		expect(() => checkSeedTarget([], {}, { ...local, dbName: 'ServiceMarketplace' })).toThrow();
		expect(() => checkSeedTarget([], { NODE_ENV: 'production' }, local)).toThrow();
	});

	it('runs on production only with both flags, NODE_ENV=production and a https site address', () => {
		expect(checkSeedTarget(['--target=prod', '--confirm'], prodEnv, atlas)).toBe('prod');
		for (const args of [['--target=prod'], ['--confirm'], ['--prod'], ['--target=prod', '--confirm', '--all']]) {
			expect(() => checkSeedTarget(args, prodEnv, atlas)).toThrow();
		}
		expect(() => checkSeedTarget(['--target=prod', '--confirm'], {}, atlas)).toThrow();
		expect(() => checkSeedTarget(['--target=prod', '--confirm'], { NODE_ENV: 'production' }, atlas)).toThrow();
	});
});
