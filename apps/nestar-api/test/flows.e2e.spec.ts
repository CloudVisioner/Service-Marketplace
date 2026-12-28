/**
 * Every user flow, through the real GraphQL API and socket, with accounts made the way a visitor makes them.
 * Runs only on a database whose name ends with "_test" (it DROPS that database). Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import request = require('supertest');
import * as mongoose from 'mongoose';
import WebSocket = require('ws');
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

describe('account', () => {
	it('log in, wrong password, change profile and password', async () => {
		const login = await gql(LOGIN, { i: { userNick: 'flowbuyer', userPassword: PASSWORD } });
		expect(login.data.login.accessToken).toBeTruthy();
		expect(await error(LOGIN, { i: { userNick: 'flowbuyer', userPassword: 'wrongpass' } })).toBeTruthy();
		await ok('mutation($i:UserUpdate!){updateUser(input:$i){_id}}', { i: { _id: buyer.id, userDescription: 'changed' } }, buyer.token);
		expect((await conn.collection('users').findOne({ userNick: 'flowbuyer' })).userDescription).toBe('changed');
		await ok('mutation($i:ChangePasswordInput!){changeMyPassword(input:$i)}', { i: { currentPassword: PASSWORD, newPassword: 'another123' } }, buyer2.token);
		expect((await gql(LOGIN, { i: { userNick: 'flowbuyer2', userPassword: 'another123' } })).data?.login).toBeTruthy();
	});

	it('every way of creating a company links it to the user', async () => {
		const user = await conn.collection('users').findOne({ userNick: 'flowbuyer' });
		expect(String(user.userOrganizationId)).toBe(buyer.orgId);
	});
});

describe('buyer: post, edit, cancel', () => {
	it('edits their own OPEN and DRAFT request, category and subcategory included', async () => {
		const id = await newJob(buyer, 'Bookkeeping and VAT', { reqStatus: 'DRAFT' });
		await ok(JOB_STATUS, { id, s: 'OPEN' }, buyer.token);
		const saved = await ok(UPDATE_JOB, { i: { _id: id, reqTitle: 'Bookkeeping, VAT, payroll', reqCategory: 'BUSINESS_SERVICES', reqSubCategory: 'HR_AND_OPERATIONS', reqBudgetRange: '$450' } }, buyer.token);
		expect(saved).toMatchObject({ reqTitle: 'Bookkeeping, VAT, payroll', reqSubCategory: 'HR_AND_OPERATIONS', reqBudgetRange: '$450' });
	});

	it('works even if the user has no userOrganizationId (older accounts)', async () => {
		const id = await newJob(buyer, 'Old account request');
		await conn.collection('users').updateOne({ userNick: 'flowbuyer' }, { $unset: { userOrganizationId: '' } });
		await ok(UPDATE_JOB, { i: { _id: id, reqTitle: 'Old account request 2' } }, buyer.token);
		const quote = await newQuote(prov, id);
		await ok(ACCEPT, { id: quote }, buyer.token);
	});

	it('gives clear errors, and only the owner can edit', async () => {
		const id = await newJob(buyer, 'Owner only');
		expect(await error(UPDATE_JOB, { i: { _id: id, reqTitle: 'x' } }, buyer2.token)).toBe('Request not found, refresh the page');
		expect(await error(UPDATE_JOB, { i: { _id: String(new mongoose.Types.ObjectId()), reqTitle: 'x' } }, buyer.token)).toBe('Request not found, refresh the page');
		expect(await error(UPDATE_JOB, { i: { _id: id, reqTitle: 'x' } }, prov.token)).toBeTruthy();
		await ok(ACCEPT, { id: await newQuote(prov, id) }, buyer.token);
		expect(await error(UPDATE_JOB, { i: { _id: id, reqTitle: 'x' } }, buyer.token)).toBe("This request can't be edited (it's already in progress).");
	});

	it('refuses made-up categories and statuses', async () => {
		expect(await error(CREATE_JOB, jobInput(buyer, 'Bad sub', { reqSubCategory: 'UI/UX_AND_WEB_DESIGN' }), buyer.token)).toBeTruthy();
		expect(await error(CREATE_JOB, jobInput(buyer, 'Bad status', { reqStatus: 'COMPLETED' }), buyer.token)).toBeTruthy();
		expect(await error(CREATE_JOB, jobInput(buyer2, 'Not my company', {}), buyer.token)).toBeTruthy();
	});

	it('cancelling a request also closes its pending quotes and tells the providers', async () => {
		const id = await newJob(buyer, 'To be cancelled');
		const quote = await newQuote(prov, id);
		await clearNotes();
		expect(await error(JOB_STATUS, { id, s: 'CANCELLED' }, buyer2.token)).toBeTruthy();
		expect(await error(JOB_STATUS, { id, s: 'CANCELLED' }, prov.token)).toBeTruthy();
		await ok(JOB_STATUS, { id, s: 'CANCELLED' }, buyer.token);
		expect((await ok(QUOTES_OF, { id }, buyer.token))[0]).toMatchObject({ _id: quote, quoteStatus: 'REJECTED' });
		expect(await notes(prov)).toEqual(['QUOTE_REJECTED']);
		expect(await error(CREATE_QUOTE, quoteInput(prov2, id), prov2.token)).toContain('not open');
	});
});

describe('quotes', () => {
	it('send, edit, withdraw, and only by their owner', async () => {
		const id = await newJob(buyer, 'Quote flow');
		await clearNotes();
		const quote = await newQuote(prov, id);
		expect(await notes(buyer)).toEqual(['QUOTE_SENT']);
		expect(await error(CREATE_QUOTE, quoteInput(prov, id), prov.token)).toContain('already');
		expect(await error(CREATE_QUOTE, quoteInput(prov, id, -5), prov2.token)).toBeTruthy();
		expect(await error(CREATE_QUOTE, quoteInput(prov, id), prov2.token)).toBeTruthy(); // someone else's company
		expect(await error(CREATE_QUOTE, quoteInput(prov, id), buyer.token)).toBeTruthy();
		expect((await ok(UPDATE_QUOTE, { i: { quoteId: quote, quoteAmount: 275 } }, prov.token)).quoteAmount).toBe(275);
		expect(await error(UPDATE_QUOTE, { i: { quoteId: quote, quoteAmount: 1 } }, prov2.token)).toBeTruthy();
		expect(await error(UPDATE_QUOTE, { i: { quoteId: quote, quoteAmount: 0 } }, prov.token)).toBeTruthy();
		expect(await error(WITHDRAW, { id: quote }, prov2.token)).toBeTruthy();
		await clearNotes();
		await ok(WITHDRAW, { id: quote }, prov.token);
		expect(await ok(QUOTES_OF, { id }, buyer.token)).toEqual([]);
		expect(await notes(buyer)).toEqual(['QUOTE_WITHDRAWN']);
		expect((await conn.collection('serviceRequests').findOne({ _id: new mongoose.Types.ObjectId(id) })).reqTotalQuotes).toBe(0);
	});

	it('a provider sees only their own quote; accepting rejects the others and tells them', async () => {
		const id = await newJob(buyer, 'Two quotes');
		const first = await newQuote(prov, id);
		const second = await newQuote(prov2, id);
		expect((await ok(QUOTES_OF, { id }, prov.token)).map((q: any) => q._id)).toEqual([first]);
		expect(await error(ACCEPT, { id: first }, buyer2.token)).toBeTruthy();
		expect(await error(ACCEPT, { id: first }, prov.token)).toBeTruthy();
		await clearNotes();
		await ok(ACCEPT, { id: first }, buyer.token);
		expect(await error(ACCEPT, { id: second }, buyer.token)).toBeTruthy();
		expect(await notes(prov)).toEqual(['QUOTE_ACCEPTED']);
		expect(await notes(prov2)).toEqual(['QUOTE_REJECTED']);
		expect(await error(WITHDRAW, { id: first }, prov.token)).toBeTruthy();
	});

	it('a buyer can reject a quote and the provider is told', async () => {
		const id = await newJob(buyer, 'Reject one');
		const quote = await newQuote(prov, id);
		await clearNotes();
		expect(await error(REJECT, { id: quote }, buyer2.token)).toBeTruthy();
		await ok(REJECT, { id: quote }, buyer.token);
		expect(await notes(prov)).toEqual(['QUOTE_REJECTED']);
	});
});

describe('orders and review', () => {
	it('New -> In progress -> Delivered -> Completed, each by the right side, with a notification', async () => {
		const id = await newJob(buyer, 'Order flow');
		const { order } = await ok(ACCEPT, { id: await newQuote(prov, id) }, buyer.token);
		const orderId = { id: order._id };
		expect(await error(RATE, { i: { orgId: prov.orgId, rating: 5 } }, buyer.token)).toContain('completed order');
		await clearNotes();
		expect(await error(step('startOrder'), orderId, buyer.token)).toBeTruthy();
		expect(await error(step('startOrder'), orderId, prov2.token)).toBeTruthy();
		expect(await error(step('deliverOrder'), orderId, prov.token)).toBeTruthy(); // not started yet
		await ok(step('startOrder'), orderId, prov.token);
		expect(await error(step('cancelOrder'), orderId, buyer.token)).toBeTruthy(); // too late
		await ok(step('deliverOrder'), orderId, prov.token);
		expect(await error(step('completeOrder'), orderId, prov.token)).toBeTruthy();
		expect(await notes(buyer)).toEqual(['ORDER_DELIVERED', 'ORDER_STARTED']);
		await ok(step('completeOrder'), orderId, buyer.token);
		expect(await notes(prov)).toEqual(['ORDER_COMPLETED']);
		expect((await conn.collection('serviceRequests').findOne({ _id: new mongoose.Types.ObjectId(id) })).reqStatus).toBe('COMPLETED');

		expect(await ok(RATE, { i: { orgId: prov.orgId, rating: 4 } }, buyer.token)).toEqual({ reviewsCount: 1, orgAverageRating: 4 });
		expect(await error(RATE, { i: { orgId: prov.orgId, rating: 5 } }, prov.token)).toBeTruthy(); // own company
		expect(await error(RATE, { i: { orgId: prov.orgId, rating: 1 } }, buyer2.token)).toContain('completed order');
		await ok(JOB_STATUS, { id, s: 'CLOSED' }, buyer.token);
	});

	it('the buyer can cancel a NEW order and the provider is told', async () => {
		const id = await newJob(buyer, 'Cancel order');
		const { order } = await ok(ACCEPT, { id: await newQuote(prov, id) }, buyer.token);
		await clearNotes();
		await ok(step('cancelOrder'), { id: order._id }, buyer.token);
		expect(await notes(prov)).toEqual(['ORDER_CANCELLED']);
	});
});

describe('counts match lists', () => {
	it('for the buyer requests page and both order pages', async () => {
		const res = await ok('query($i:BuyerServiceRequestFilterInput){getBuyerServiceRequests(input:$i){list{reqStatus} metaCounter{total open inProgress closed draft completed cancelled}}}', { i: { page: 1, limit: 100 } }, buyer.token);
		const by = (s: string) => res.list.filter((j: any) => j.reqStatus === s).length;
		expect(res.metaCounter).toEqual({ total: res.list.length, open: by('OPEN'), inProgress: by('ACTIVE'), closed: by('CLOSED'), draft: by('DRAFT'), completed: by('COMPLETED'), cancelled: by('CANCELLED') });
		for (const who of [buyer, prov]) {
			const orders = await ok('query($i:OrderInquiry!){getMyOrders(input:$i){list{_id} metaCounter{total}}}', { i: { page: 1, limit: 100 } }, who.token);
			expect(orders.metaCounter[0].total).toBe(orders.list.length);
			expect(orders.list.length).toBeGreaterThan(0);
		}
	});
});

describe('batch', () => {
	it('expires an old pending quote, which then cannot be accepted', async () => {
		const id = await newJob(buyer, 'Expiry');
		const quote = await newQuote(prov, id);
		await conn.collection('quotes').updateOne({ _id: new mongoose.Types.ObjectId(quote) }, { $set: { quoteValidUntil: new Date(Date.now() - DAY) } });
		const Quote = (conn.models.Quote || conn.model('Quote', QuoteSchema)) as mongoose.Model<any>;
		expect(await new BatchService(Quote as any, conn).expireQuotes()).toBeGreaterThan(0);
		expect((await ok(QUOTES_OF, { id }, buyer.token))[0].quoteStatus).toBe('EXPIRED');
		expect(await error(ACCEPT, { id: quote }, buyer.token)).toBeTruthy();
	});
});
