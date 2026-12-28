/**
 * Private chat, review text, expiry notifications and the duplicate-title rule.
 * Runs only on a database whose name ends with "_test" (it DROPS that database). Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import request = require('supertest');
import * as mongoose from 'mongoose';
import WebSocket = require('ws');
import { resetDemoData } from '../src/demo/demo-data';
import { AppModule } from '../src/app.module';
import { createValidationPipe } from '../src/validation-pipe';
import { getMongoConfig } from '../src/database/mongo-config';
import { BatchService } from '../../nestar-batch/src/batch.service';
import QuoteSchema from '../src/schemas/Quote.model';

let app: INestApplication;
let conn: mongoose.Connection;
let port: number;
const DAY = 86400000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

async function gql(query: string, variables: any = {}, token?: string) {
	const req = request(app.getHttpServer()).post('/graphql').set('Content-Type', 'application/json');
	if (token) req.set('Authorization', `Bearer ${token}`);
	return (await req.send({ query, variables })).body as { data?: any; errors?: Array<{ message: string }> };
}
async function ok(query: string, variables: any, token: string) {
	const res = await gql(query, variables, token);
	expect(res.errors?.[0]?.message).toBeUndefined();
	return res.data[Object.keys(res.data)[0]];
}
const error = async (query: string, variables: any, token?: string) => (await gql(query, variables, token)).errors?.[0]?.message ?? '';

const LOGIN = 'mutation($i:LoginInput!){login(input:$i){_id accessToken}}';
const PASSWORD = 'secret123';
type Who = { token: string; id: string; orgId: string };
async function signUp(nick: string, role: 'BUYER' | 'PROVIDER'): Promise<Who> {
	const res = await gql('mutation($i:SignupInput!){signup(input:$i){accessToken user{_id}}}', {
		i: { userEmail: `${nick}@x.test`, userNick: nick, userPassword: PASSWORD, userRole: role },
	});
	expect(res.errors?.[0]?.message).toBeUndefined();
	return { token: res.data.signup.accessToken, id: res.data.signup.user._id, orgId: '' };
}
/** The same calls the settings and organization pages make. */
async function createOrg(who: Who, name: string, orgType: 'BUYER' | 'SERVICE_PROVIDER') {
	const org =
		orgType === 'BUYER'
			? await ok('mutation($i:BuyerOrganizationInput!){createOrUpdateBuyerOrganization(input:$i){_id}}', { i: { organizationName: name, organizationDescription: 'x', organizationIndustry: 'IT', organizationLocation: 'Seoul' } }, who.token)
			: await ok('mutation($i:ProviderOrganizationInput!){createProviderOrgProf(input:$i){_id}}', { i: { organizationName: name, organizationDescription: 'x', organizationCountry: 'South Korea', organizationCategories: ['BUSINESS_SERVICES'], organizationSubCategories: ['FINANCIAL_AND_LEGAL'] } }, who.token);
	who.orgId = org._id;
}

const CREATE_JOB = 'mutation($i:ServiceRequestInput!){createServiceRequest(input:$i){_id reqStatus}}';
const jobInput = (who: Who, title: string, extra: any = {}) => ({
	i: { reqTitle: title, reqDescription: 'text', reqBuyerOrgId: who.orgId, reqCategory: 'BUSINESS_SERVICES', reqSubCategory: 'FINANCIAL_AND_LEGAL', reqBudgetRange: '$300', reqDeadline: inDays(30), reqStatus: 'OPEN', ...extra },
});
const UPDATE_JOB = 'mutation($i:ServiceRequestUpdate!){updateServiceRequest(input:$i){_id reqTitle reqCategory reqSubCategory reqBudgetRange}}';
const JOB_STATUS = 'mutation($id:String!,$s:ServiceRequestStatus!){updateServiceRequestStatus(requestId:$id,status:$s){reqStatus}}';
const CREATE_QUOTE = 'mutation($o:String!,$i:QuoteInput!){createQuote(orgId:$o,input:$i){_id}}';
const quoteInput = (who: Who, jobId: string, amount = 250) => ({ o: who.orgId, i: { quoteServiceReqId: jobId, quoteMessage: 'We can', quoteAmount: amount, quoteValidUntil: inDays(14) } });
const UPDATE_QUOTE = 'mutation($i:QuoteUpdate!){updateQuote(input:$i){_id quoteAmount}}';
const WITHDRAW = 'mutation($id:String!){deleteQuote(quoteId:$id){_id}}';
const ACCEPT = 'mutation($id:String!){acceptQuote(quoteId:$id){order{_id orderStatus}}}';
const REJECT = 'mutation($id:String!){rejectQuote(quoteId:$id){quoteStatus}}';
const step = (name: string) => `mutation($id:String!){${name}(orderId:$id){orderStatus}}`;
const RATE = 'mutation($i:RateOrganizationInput!){rateOrganization(input:$i){reviewsCount orgAverageRating}}';
const QUOTES_OF = 'query($id:String!){getQuotesByRequest(requestId:$id){_id quoteStatus}}';

const newJob = async (buyer: Who, title: string, extra: any = {}) => (await ok(CREATE_JOB, jobInput(buyer, title, extra), buyer.token))._id as string;
const newQuote = async (provider: Who, jobId: string, amount?: number) => (await ok(CREATE_QUOTE, quoteInput(provider, jobId, amount), provider.token))._id as string;
const notes = async (who: Who) =>
	(await ok('query($i:NotificationInquiry!){getMyNotifications(input:$i){list{type message}}}', { i: { page: 1, limit: 50, search: {} } }, who.token)).list.map((n: any) => n.type) as string[];
const clearNotes = () => conn.collection('notifications').deleteMany({});

let buyer: Who, buyer2: Who, prov: Who, prov2: Who;

beforeAll(async () => {
	const { uri, dbName } = getMongoConfig();
	if (!dbName.endsWith('_test')) throw new Error(`Refusing to run: "${dbName}" does not end with _test`);
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
	app = module.createNestApplication();
	app.useGlobalPipes(createValidationPipe());
	app.useWebSocketAdapter(new WsAdapter(app));
	await app.listen(0);
	port = app.getHttpServer().address().port;

	buyer = await signUp('flowbuyer', 'BUYER');
	buyer2 = await signUp('flowbuyer2', 'BUYER');
	prov = await signUp('flowprov', 'PROVIDER');
	prov2 = await signUp('flowprov2', 'PROVIDER');
	await createOrg(buyer, 'Flow Buyer Co', 'BUYER');
	await createOrg(buyer2, 'Other Buyer Co', 'BUYER');
	await createOrg(prov, 'Flow Provider Co', 'SERVICE_PROVIDER');
	await createOrg(prov2, 'Other Provider Co', 'SERVICE_PROVIDER');
}, 120000);

afterAll(async () => {
	await conn.dropDatabase();
	await conn.close();
	await app.close();
});

const SEND = 'mutation($i:ChatSendInput!){sendChatMessage(input:$i){_id text mine}}';
const CONVERSATION = 'query($q:String!){getChatConversation(quoteId:$q){title otherName canSend messages{text mine}}}';
const THREADS = 'query{getChatThreads{quoteId title otherName lastText unread}}';
const UNREAD = 'query{getUnreadChatCount}';
const READ = 'mutation($q:String!){markChatRead(quoteId:$q)}';
const say = (who: Who, quoteId: string, text: string) => ok(SEND, { i: { quoteId, text } }, who.token);
const REVIEW = 'mutation($i:RateOrganizationInput!){rateOrganization(input:$i){reviewsCount orgAverageRating}}';
const PROFILE = 'query($id:String!){getProviderDetail(orgId:$id){reviewsCount myRating myComment orgReviews{rating comment authorName projectTitle}}}';
const noteList = async (who: Who) =>
	(await ok('query($i:NotificationInquiry!){getMyNotifications(input:$i){list{type message}}}', { i: { page: 1, limit: 50, search: {} } }, who.token)).list as Array<{ type: string; message: string }>;

/** Listens on the real websocket, like the page does. */
async function listen(who: Who) {
	const events: any[] = [];
	const ws = new WebSocket(`ws://127.0.0.1:${port}`);
	ws.on('message', (raw) => events.push(JSON.parse(raw.toString())));
	await new Promise((resolve) => ws.on('open', resolve));
	ws.send(JSON.stringify({ event: 'auth', data: who.token }));
	await new Promise((resolve) => setTimeout(resolve, 300));
	return { ws, events };
}

describe('private chat per quote', () => {
	let job: string, quote: string;
	beforeAll(async () => {
		job = await newJob(buyer, 'Chat job');
		quote = await newQuote(prov, job);
	});

	it('buyer and provider of the quote talk, with unread counts and a live push', async () => {
		const [onBuyer, onStranger] = [await listen(buyer), await listen(prov2)];
		await say(prov, quote, 'Hello, any questions?');
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(onBuyer.events.some((e) => e.event === 'chat' && e.quoteId === quote)).toBe(true);
		expect(onStranger.events.some((e) => e.event === 'chat')).toBe(false);
		expect(JSON.stringify(onBuyer.events)).not.toContain('any questions'); // the push carries no text
		onBuyer.ws.close();
		onStranger.ws.close();

		expect(await ok(UNREAD, {}, buyer.token)).toBe(1);
		expect(await ok(UNREAD, {}, prov.token)).toBe(0);
		const mine = await ok(CONVERSATION, { q: quote }, buyer.token);
		expect(mine).toMatchObject({ title: 'Chat job', otherName: 'Flow Provider Co', canSend: true, messages: [{ text: 'Hello, any questions?', mine: false }] });
		expect(await ok(READ, { q: quote }, buyer.token)).toBe(1);
		expect(await ok(UNREAD, {}, buyer.token)).toBe(0);
		await say(buyer, quote, '  Yes: when can you start?  ');
		expect(await ok(THREADS, {}, prov.token)).toMatchObject([{ quoteId: quote, otherName: 'Flow Buyer Co', lastText: 'Yes: when can you start?', unread: 1 }]);
	});

	it('nobody else can read, write or see that it exists', async () => {
		for (const stranger of [buyer2, prov2]) {
			expect(await error(CONVERSATION, { q: quote }, stranger.token)).toBe('Conversation not found.');
			expect(await error(SEND, { i: { quoteId: quote, text: 'let me in' } }, stranger.token)).toBe('Conversation not found.');
			expect(await error(READ, { q: quote }, stranger.token)).toBe('Conversation not found.');
			expect(await ok(THREADS, {}, stranger.token)).toEqual([]);
			expect(await ok(UNREAD, {}, stranger.token)).toBe(0);
		}
		expect(await error(CONVERSATION, { q: quote })).toBeTruthy(); // logged out
		await conn.collection('users').updateOne({ userNick: 'flowprov2' }, { $set: { userRole: 'ADMIN' } });
		expect(await error(CONVERSATION, { q: quote }, prov2.token)).toBe('Conversation not found.');
		await conn.collection('users').updateOne({ userNick: 'flowprov2' }, { $set: { userRole: 'PROVIDER' } });
	});

	it('refuses empty, too long and too many messages', async () => {
		expect(await error(SEND, { i: { quoteId: quote, text: '   ' } }, prov.token)).toBeTruthy();
		expect(await error(SEND, { i: { quoteId: quote, text: 'x'.repeat(1001) } }, prov.token)).toBeTruthy();
		const results: string[] = [];
		for (let i = 0; i < 7; i++) results.push(await error(SEND, { i: { quoteId: quote, text: `spam ${i}` } }, prov.token));
		expect(results).toContain('Too many messages. Wait a few seconds.');
	});

	it('goes on after acceptance, is read-only after rejection, and disappears with a withdrawn quote', async () => {
		const other = await newQuote(prov2, job);
		await say(prov2, other, 'Pick us');
		await ok(ACCEPT, { id: quote }, buyer.token);
		await say(buyer, quote, 'Accepted, thank you');
		expect((await ok(CONVERSATION, { q: other }, prov2.token)).canSend).toBe(false);
		expect(await error(SEND, { i: { quoteId: other, text: 'still there?' } }, prov2.token)).toContain('closed');

		const j2 = await newJob(buyer, 'Chat job to withdraw');
		const q2 = await newQuote(prov, j2);
		await say(buyer, q2, 'Hi');
		await ok(WITHDRAW, { id: q2 }, prov.token);
		expect(await conn.collection('chatMessages').countDocuments({ quoteId: new mongoose.Types.ObjectId(q2) })).toBe(0);
	});

	it('the daily demo reset removes shared demo messages only, never real or sandbox ones', async () => {
		const messages = conn.collection('chatMessages');
		const real = await messages.countDocuments({ isDemo: { $ne: true } });
		await messages.insertMany([{ text: 'shared demo', isDemo: true }, { text: 'sandbox', isDemo: true, demoSandboxId: 'a'.repeat(24) }]);
		await resetDemoData(conn as any, 'http://localhost:3001');
		expect((await messages.find({ isDemo: true }).toArray()).map((m) => m.text)).toEqual(['sandbox']);
		expect(await messages.countDocuments({ isDemo: { $ne: true } })).toBe(real);
		await messages.deleteMany({ isDemo: true });
	});
});

describe('review text next to the stars', () => {
	it('saves, shows on the profile, keeps the text when only the stars change, and refuses long text', async () => {
		const job = await newJob(buyer, 'Reviewed job');
		const quote = await newQuote(prov, job);
		expect(await error(REVIEW, { i: { orgId: prov.orgId, rating: 4, comment: 'too early' } }, buyer.token)).toContain('completed order');
		const order = (await ok(ACCEPT, { id: quote }, buyer.token)).order._id;
		await ok(step('startOrder'), { id: order }, prov.token);
		await ok(step('deliverOrder'), { id: order }, prov.token);
		await ok(step('completeOrder'), { id: order }, buyer.token);

		const before = (await ok(PROFILE, { id: prov.orgId }, buyer.token)).reviewsCount;
		await ok(REVIEW, { i: { orgId: prov.orgId, rating: 4, comment: '  Fast and careful.  ' } }, buyer.token);
		await ok(REVIEW, { i: { orgId: prov.orgId, rating: 4, comment: 'Fast and careful.' } }, buyer.token); // saving twice keeps it
		let profile = await ok(PROFILE, { id: prov.orgId }, buyer.token);
		expect(profile).toMatchObject({ reviewsCount: before + 1, myRating: 4, myComment: 'Fast and careful.' });
		expect(profile.orgReviews).toEqual([{ rating: 4, comment: 'Fast and careful.', authorName: 'Flow Buyer Co', projectTitle: 'Reviewed job' }]);

		await ok(REVIEW, { i: { orgId: prov.orgId, rating: 5 } }, buyer.token);
		profile = await ok(PROFILE, { id: prov.orgId }, buyer.token);
		expect(profile).toMatchObject({ myRating: 5, myComment: 'Fast and careful.' });
		expect(await error(REVIEW, { i: { orgId: prov.orgId, rating: 5, comment: 'x'.repeat(501) } }, buyer.token)).toBeTruthy();
	});
});

describe('expired quotes tell both sides, once', () => {
	const past = (id: string) => conn.collection('quotes').updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { quoteValidUntil: new Date(Date.now() - DAY) } });
	const about = async (who: Who, title: string) => (await noteList(who)).filter((n) => n.type === 'QUOTE_EXPIRED' && n.message.includes(title));

	it('from the batch job', async () => {
		const quote = await newQuote(prov, await newJob(buyer, 'Expires by batch'));
		await past(quote);
		const Quote = conn.model('Quote', QuoteSchema) as mongoose.Model<any>;
		const batch = new BatchService(Quote as any, conn);
		expect(await batch.expireQuotes()).toBe(1);
		expect(await batch.expireQuotes()).toBe(0);
		expect(await about(prov, 'Expires by batch')).toEqual([{ type: 'QUOTE_EXPIRED', message: 'Your quote for "Expires by batch" has expired.' }]);
		expect(await about(buyer, 'Expires by batch')).toEqual([{ type: 'QUOTE_EXPIRED', message: 'The quote from Flow Provider Co for "Expires by batch" has expired.' }]);
	});

	it('when the buyer tries to accept before the batch ran', async () => {
		const quote = await newQuote(prov, await newJob(buyer, 'Expires at accept'));
		await past(quote);
		expect(await error(ACCEPT, { id: quote }, buyer.token)).toContain('expired');
		expect(await error(ACCEPT, { id: quote }, buyer.token)).toBeTruthy();
		expect(await about(prov, 'Expires at accept')).toHaveLength(1);
		expect(await about(buyer, 'Expires at accept')).toHaveLength(1);
	});
});

describe('duplicate titles: only your own open requests', () => {
	it('another buyer may use the same title; the same buyer may not have two open', async () => {
		await newJob(buyer, 'Same Title');
		await newJob(buyer2, 'Same Title');
		expect(await error(CREATE_JOB, jobInput(buyer, 'same title'), buyer.token)).toContain('already have an open request');

		const draft = await newJob(buyer, 'Same Title', { reqStatus: 'DRAFT' });
		expect(await error(JOB_STATUS, { id: draft, s: 'OPEN' }, buyer.token)).toContain('already have an open request');

		const other = await newJob(buyer, 'Another Title');
		expect(await error(UPDATE_JOB, { i: { _id: other, reqTitle: 'Same Title' } }, buyer.token)).toContain('already have an open request');
		await ok(UPDATE_JOB, { i: { _id: draft, reqTitle: 'Same Title' } }, buyer.token);
	});

	it('a finished or cancelled request frees its title, and special characters are plain text', async () => {
		const first = await newJob(buyer, 'Logo (v2) + more');
		await ok(JOB_STATUS, { id: first, s: 'CANCELLED' }, buyer.token);
		await newJob(buyer, 'Logo (v2) + more');
		expect(await error(CREATE_JOB, jobInput(buyer, 'Logo (v2) + more'), buyer.token)).toContain('already have');
		await newJob(buyer, 'Logo v2 more');
	});
});
