/**
 * Orders and write access, tested through the real GraphQL API.
 * Covers: accept quote (one transaction, double accept), the order steps for every role, every wrong status change,
 * and "nobody may change another user's job, quote or order by changing the ID".
 *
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
import OrganizationSchema from '../src/schemas/Organization.model';
import ServiceRequestSchema from '../src/schemas/ServiceRequest.model';
import QuoteSchema from '../src/schemas/Quote.model';
import OrderSchema from '../src/schemas/Order.model';

const PASSWORD = 'Test1234';
const id = () => new mongoose.Types.ObjectId();
const DAY = 86400000;

let app: INestApplication;
let conn: mongoose.Connection;
let Job: mongoose.Model<any>, Quote: mongoose.Model<any>, Order: mongoose.Model<any>;
const token: Record<string, string> = {};
const orgs: Record<string, any> = {};
const users: Record<string, any> = {};

async function gql(query: string, variables: any = {}, as?: string) {
	const req = request(app.getHttpServer()).post('/graphql').set('Content-Type', 'application/json');
	if (as) req.set('Authorization', `Bearer ${token[as]}`);
	const res = await req.send({ query, variables });
	return res.body as { data?: any; errors?: Array<{ message: string; code?: string }> };
}

const ACCEPT = `mutation($id:String!){acceptQuote(quoteId:$id){order{_id orderStatus} quote{quoteStatus} serviceRequest{reqStatus}}}`;
const REJECT = `mutation($id:String!){rejectQuote(quoteId:$id){quoteStatus}}`;
const UPDATE_QUOTE = `mutation($i:QuoteUpdate!){updateQuote(input:$i){_id quoteAmount}}`;
const DELETE_QUOTE = `mutation($id:String!){deleteQuote(quoteId:$id){_id}}`;
const UPDATE_JOB = `mutation($i:ServiceRequestUpdate!){updateServiceRequest(input:$i){_id reqTitle}}`;
const JOB_STATUS = `mutation($id:String!,$s:ServiceRequestStatus!){updateServiceRequestStatus(requestId:$id,status:$s){reqStatus}}`;
const step = (name: string) => `mutation($id:String!){${name}(orderId:$id){_id orderStatus}}`;
const MY_ORDERS = `query($i:OrderInquiry!){getMyOrders(input:$i){list{_id orderStatus orderServiceReqData{reqTitle reqStatus} orderProviderOrgData{organizationName}} metaCounter{total}}}`;
const ONE_ORDER = `query($id:String!){getOrder(orderId:$id){_id orderStatus}}`;
const CREATE_QUOTE = `mutation($o:String!,$i:QuoteInput!){createQuote(orgId:$o,input:$i){_id}}`;

const myOrders = (as?: string, status?: string) => gql(MY_ORDERS, { i: { page: 1, limit: 50, ...(status ? { status } : {}) } }, as);
const orderIds = (r: any) => (r.data?.getMyOrders?.list || []).map((o: any) => o._id).sort();
const ok = (r: any) => expect(r.errors).toBeUndefined();
const fails = (r: any) => expect(r.errors?.length).toBeGreaterThan(0);

async function newJob(buyer: 'buyA' | 'buyB', title: string, status = 'OPEN') {
	const _id = id();
	await Job.create({
		_id, reqTitle: title, reqDescription: `${title} text`, reqBuyerOrgId: orgs[buyer], reqCreatedByUserId: users[buyer],
		reqStatus: status, reqCategory: 'IT_AND_SOFTWARE', reqBudgetRange: '$1', reqDeadline: new Date(Date.now() + DAY),
		reqUrgency: 'NORMAL', isFlagged: false,
	});
	return _id.toString();
}
async function newQuote(jobId: string, prov: 'prov1' | 'prov2' | 'prov3', amount: number, status = 'PENDING') {
	const _id = id();
	await Quote.create({
		_id, quoteProviderOrgId: orgs[prov], quoteServiceReqId: jobId, quoteCreatedByUserId: users[prov], quoteMessage: 'm',
		quoteStatus: status, quoteTotalLikes: 0, quoteAmount: amount, quoteValidUntil: new Date(Date.now() + DAY), isFlagged: false,
	});
	return _id.toString();
}
/** Job + one quote accepted through the real API. Returns the order id. */
async function orderFor(title: string, buyer: 'buyA' | 'buyB' = 'buyA', prov: 'prov1' | 'prov2' = 'prov1') {
	const job = await newJob(buyer, title);
	const quote = await newQuote(job, prov, 500);
	const r = await gql(ACCEPT, { id: quote }, buyer);
	ok(r);
	return { job, quote, order: r.data.acceptQuote.order._id as string };
}
const orderStatus = async (orderId: string) => (await Order.findById(orderId).lean() as any).orderStatus;
const jobStatus = async (jobId: string) => (await Job.findById(jobId).lean() as any).reqStatus;
const quoteStatus = async (quoteId: string) => (await Quote.findById(quoteId).lean() as any).quoteStatus;

beforeAll(async () => {
	const { dbName, uri } = getMongoConfig();
	if (!dbName.endsWith('_test')) {
		throw new Error(`Refusing to run: database "${dbName}" does not end with _test.`);
	}
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	const User = conn.model('User', UserSchema) as mongoose.Model<any>;
	const Org = conn.model('Organization', OrganizationSchema) as mongoose.Model<any>;
	Job = conn.model('ServiceRequest', ServiceRequestSchema) as mongoose.Model<any>;
	Quote = conn.model('Quote', QuoteSchema) as mongoose.Model<any>;
	Order = conn.model('Order', OrderSchema) as mongoose.Model<any>;
	await Order.syncIndexes();
	const hash = await bcrypt.hash(PASSWORD, 4);

	async function account(nick: string, role: string, orgKey: string | null, orgType?: string) {
		const userId = id();
		users[nick] = userId;
		let orgId: any;
		if (orgKey) {
			orgId = id();
			await Org.create({ _id: orgId, organizationName: `org-${nick}`, orgType, orgOwnerUserId: userId, orgStatus: 'ACTIVE' });
			orgs[nick] = orgId;
		}
		await User.create({
			_id: userId, userNick: nick, userEmail: `${nick}@test.test`, userPassword: hash, userRole: role, userStatus: 'ACTIVE',
			userAuthType: 'EMAIL', userTotalServiceRequests: 0, userTotalQuotes: 0, userOrgCount: orgId ? 1 : 0,
			...(orgId ? { userOrganizationId: orgId } : {}),
		});
	}
	await account('adm', 'ADMIN', null);
	await account('buyA', 'BUYER', 'A', 'BUYER');
	await account('buyB', 'BUYER', 'B', 'BUYER');
	await account('prov1', 'PROVIDER', 'P1', 'SERVICE_PROVIDER');
	await account('prov2', 'PROVIDER', 'P2', 'SERVICE_PROVIDER');
	await account('prov3', 'PROVIDER', 'P3', 'SERVICE_PROVIDER');

	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	app = moduleRef.createNestApplication();
	app.useGlobalPipes(createValidationPipe()); // same input rules as main.ts
	await app.init();

	for (const nick of ['buyA', 'buyB', 'prov1', 'prov2', 'prov3']) {
		const r = await gql(`mutation($i:LoginInput!){login(input:$i){accessToken}}`, { i: { userNick: nick, userPassword: PASSWORD } });
		token[nick] = r.data?.login?.accessToken;
	}
	const a = await gql(`mutation($i:AdminLoginInput!){adminLogin(input:$i){token}}`, { i: { userEmail: 'adm@test.test', password: PASSWORD } });
	token.adm = a.data?.adminLogin?.token;
}, 120000);

afterAll(async () => {
	await app?.close();
	await conn?.close();
});

describe('writing: nobody changes another user\'s job, quote or order by changing the ID', () => {
	let job: string, q1: string, q2: string;
	beforeAll(async () => {
		job = await newJob('buyA', 'W-job');
		q1 = await newQuote(job, 'prov1', 100);
		q2 = await newQuote(job, 'prov2', 200);
	});

	it("another buyer cannot accept or reject quotes on this buyer's job: answers 'not found' and nothing changes", async () => {
		const missing = await gql(ACCEPT, { id: id().toString() }, 'buyB');
		for (const [m, v] of [[ACCEPT, { id: q1 }], [REJECT, { id: q1 }]] as const) {
			const r = await gql(m, v, 'buyB');
			fails(r);
			expect(r.errors![0].message).toBe(missing.errors![0].message);
		}
		expect(await quoteStatus(q1)).toBe('PENDING');
		expect(await jobStatus(job)).toBe('OPEN');
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(0);
	});
	it("another buyer cannot edit or change the status of this buyer's job", async () => {
		const missing = await gql(JOB_STATUS, { id: id().toString(), s: 'CANCELLED' }, 'buyB');
		const r1 = await gql(UPDATE_JOB, { i: { _id: job, reqTitle: 'hacked' } }, 'buyB');
		const r2 = await gql(JOB_STATUS, { id: job, s: 'CANCELLED' }, 'buyB');
		fails(r1);
		fails(r2);
		expect(r2.errors![0].message).toBe(missing.errors![0].message);
		expect((await Job.findById(job).lean() as any).reqTitle).toBe('W-job');
		expect(await jobStatus(job)).toBe('OPEN');
	});
	it("a provider cannot accept or reject quotes (buyer-only)", async () => {
		fails(await gql(ACCEPT, { id: q1 }, 'prov1'));
		fails(await gql(REJECT, { id: q1 }, 'prov1'));
		expect(await quoteStatus(q1)).toBe('PENDING');
	});
	it("another provider cannot update or delete a provider's quote", async () => {
		const missing = await gql(DELETE_QUOTE, { id: id().toString() }, 'prov2');
		const r1 = await gql(UPDATE_QUOTE, { i: { quoteId: q1, quoteAmount: 1 } }, 'prov2');
		const r2 = await gql(DELETE_QUOTE, { id: q1 }, 'prov2');
		fails(r1);
		fails(r2);
		expect(r2.errors![0].message).toBe(missing.errors![0].message);
		const q: any = await Quote.findById(q1).lean();
		expect(q.quoteAmount).toBe(100);
	});
	it('a buyer cannot update or delete a quote (provider-only)', async () => {
		fails(await gql(UPDATE_QUOTE, { i: { quoteId: q1, quoteAmount: 1 } }, 'buyA'));
		fails(await gql(DELETE_QUOTE, { id: q1 }, 'buyA'));
		expect(await Quote.countDocuments({ _id: q1 })).toBe(1);
	});
	it('the owner provider can update and delete their own PENDING quote', async () => {
		ok(await gql(UPDATE_QUOTE, { i: { quoteId: q1, quoteAmount: 150 } }, 'prov1'));
		expect(((await Quote.findById(q1).lean()) as any).quoteAmount).toBe(150);
		const extra = await newQuote(await newJob('buyA', 'W-job2'), 'prov3', 10);
		ok(await gql(DELETE_QUOTE, { id: extra }, 'prov3'));
		expect(await Quote.countDocuments({ _id: extra })).toBe(0);
	});
	it("the buyer cannot accept a quote on another buyer's job either", async () => {
		const other = await newJob('buyB', 'W-jobB');
		const oq = await newQuote(other, 'prov1', 50);
		fails(await gql(ACCEPT, { id: oq }, 'buyA'));
		expect(await quoteStatus(oq)).toBe('PENDING');
	});
	it('the owner buyer can reject a PENDING quote, and only once', async () => {
		ok(await gql(REJECT, { id: q2 }, 'buyA'));
		expect(await quoteStatus(q2)).toBe('REJECTED');
		fails(await gql(REJECT, { id: q2 }, 'buyA'));
	});
	it('logged out: every write fails', async () => {
		fails(await gql(ACCEPT, { id: q1 }));
		fails(await gql(step('startOrder'), { id: id().toString() }));
		fails(await gql(UPDATE_QUOTE, { i: { quoteId: q1, quoteAmount: 1 } }));
	});
});

describe('accept a quote: one transaction, one order', () => {
	it('creates the order, accepts the quote, rejects the others and sets the job ACTIVE', async () => {
		const job = await newJob('buyA', 'A-job');
		const q1 = await newQuote(job, 'prov1', 100);
		const q2 = await newQuote(job, 'prov2', 200);
		const r = await gql(ACCEPT, { id: q1 }, 'buyA');
		ok(r);
		expect(r.data.acceptQuote.order.orderStatus).toBe('NEW');
		expect(await quoteStatus(q1)).toBe('ACCEPTED');
		expect(await quoteStatus(q2)).toBe('REJECTED');
		expect(await jobStatus(job)).toBe('ACTIVE');
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(1);
	});
	it('accepting the same quote again, or another quote of the same job, creates no second order', async () => {
		const job = await newJob('buyA', 'A-job-twice');
		const q1 = await newQuote(job, 'prov1', 100);
		const q2 = await newQuote(job, 'prov2', 200);
		ok(await gql(ACCEPT, { id: q1 }, 'buyA'));
		fails(await gql(ACCEPT, { id: q1 }, 'buyA'));
		fails(await gql(ACCEPT, { id: q2 }, 'buyA'));
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(1);
		expect(await quoteStatus(q2)).toBe('REJECTED');
	});
	it('two different quotes accepted at the same moment: only one order', async () => {
		const job = await newJob('buyA', 'A-job-race');
		const q1 = await newQuote(job, 'prov1', 100);
		const q2 = await newQuote(job, 'prov2', 200);
		const [a, b] = await Promise.all([gql(ACCEPT, { id: q1 }, 'buyA'), gql(ACCEPT, { id: q2 }, 'buyA')]);
		expect([!!a.errors, !!b.errors].sort()).toEqual([false, true]);
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(1);
		const accepted = await Quote.countDocuments({ quoteServiceReqId: job, quoteStatus: 'ACCEPTED' });
		expect(accepted).toBe(1);
		expect(await jobStatus(job)).toBe('ACTIVE');
	});
	it('the same quote accepted twice at the same moment: only one order', async () => {
		const job = await newJob('buyA', 'A-job-race2');
		const q1 = await newQuote(job, 'prov1', 100);
		const res = await Promise.all([1, 2, 3].map(() => gql(ACCEPT, { id: q1 }, 'buyA')));
		expect(res.filter((r) => !r.errors)).toHaveLength(1);
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(1);
	});
	it('a job that is not OPEN cannot accept a quote', async () => {
		const job = await newJob('buyA', 'A-job-draft', 'DRAFT');
		const q = await newQuote(job, 'prov1', 100);
		fails(await gql(ACCEPT, { id: q }, 'buyA'));
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(0);
		expect(await quoteStatus(q)).toBe('PENDING');
	});
});

describe('who sees which order', () => {
	let o: { job: string; quote: string; order: string };
	beforeAll(async () => {
		o = await orderFor('V-job', 'buyA', 'prov1');
	});
	it('buyer and provider of the order see it; admin sees it', async () => {
		for (const u of ['buyA', 'prov1', 'adm']) {
			expect(orderIds(await myOrders(u))).toContain(o.order);
			expect((await gql(ONE_ORDER, { id: o.order }, u)).data.getOrder._id).toBe(o.order);
		}
	});
	it('other buyers and other providers do not see it, and get "not found"', async () => {
		const missing = await gql(ONE_ORDER, { id: id().toString() }, 'buyB');
		for (const u of ['buyB', 'prov2', 'prov3']) {
			expect(orderIds(await myOrders(u))).not.toContain(o.order);
			const r = await gql(ONE_ORDER, { id: o.order }, u);
			fails(r);
			expect(r.errors![0].message).toBe(missing.errors![0].message);
		}
	});
	it('the list shows job and provider data, and filters by status', async () => {
		const r = await myOrders('buyA');
		const mine = r.data.getMyOrders.list.find((x: any) => x._id === o.order);
		expect(mine.orderServiceReqData.reqTitle).toBe('V-job');
		expect(mine.orderProviderOrgData.organizationName).toBe('org-prov1');
		const none = await myOrders('buyA', 'COMPLETED');
		expect(orderIds(none)).not.toContain(o.order);
	});
	it('admin sees all orders', async () => {
		const all = await Order.countDocuments({});
		const r = await myOrders('adm');
		expect(r.data.getMyOrders.metaCounter[0].total).toBe(all);
	});
	it('logged out sees nothing', async () => {
		fails(await myOrders(undefined));
		fails(await gql(ONE_ORDER, { id: o.order }));
	});
});

describe('order steps: NEW -> IN_PROGRESS -> DELIVERED -> COMPLETED', () => {
	it('the full happy path, with the right person at each step', async () => {
		const o = await orderFor('S-happy');
		ok(await gql(step('startOrder'), { id: o.order }, 'prov1'));
		expect(await orderStatus(o.order)).toBe('IN_PROGRESS');
		ok(await gql(step('deliverOrder'), { id: o.order }, 'prov1'));
		expect(await orderStatus(o.order)).toBe('DELIVERED');
		ok(await gql(step('completeOrder'), { id: o.order }, 'buyA'));
		expect(await orderStatus(o.order)).toBe('COMPLETED');
		expect(await jobStatus(o.job)).toBe('COMPLETED');
	});

	it('wrong person: roles and other organizations are refused', async () => {
		const o = await orderFor('S-roles');
		const missing = await gql(step('startOrder'), { id: id().toString() }, 'prov2');
		// buyer cannot start or deliver, provider cannot complete or cancel
		fails(await gql(step('startOrder'), { id: o.order }, 'buyA'));
		fails(await gql(step('deliverOrder'), { id: o.order }, 'buyA'));
		fails(await gql(step('completeOrder'), { id: o.order }, 'prov1'));
		fails(await gql(step('cancelOrder'), { id: o.order }, 'prov1'));
		// another provider / another buyer: "not found"
		const r1 = await gql(step('startOrder'), { id: o.order }, 'prov2');
		const r2 = await gql(step('cancelOrder'), { id: o.order }, 'buyB');
		const r3 = await gql(step('completeOrder'), { id: o.order }, 'buyB');
		for (const r of [r1, r2, r3]) {
			fails(r);
			expect(r.errors![0].message).toBe(missing.errors![0].message);
		}
		// admin cannot use the buyer/provider steps
		fails(await gql(step('startOrder'), { id: o.order }, 'adm'));
		fails(await gql(step('cancelOrder'), { id: o.order }, 'adm'));
		expect(await orderStatus(o.order)).toBe('NEW');
	});

	it('every wrong status change is refused (no skipping, no going back)', async () => {
		const o = await orderFor('S-wrong');
		const expectStays = async (status: string) => expect(await orderStatus(o.order)).toBe(status);

		// from NEW: cannot deliver or complete
		fails(await gql(step('deliverOrder'), { id: o.order }, 'prov1'));
		fails(await gql(step('completeOrder'), { id: o.order }, 'buyA'));
		await expectStays('NEW');

		ok(await gql(step('startOrder'), { id: o.order }, 'prov1'));
		// from IN_PROGRESS: cannot start again, complete, or cancel
		fails(await gql(step('startOrder'), { id: o.order }, 'prov1'));
		fails(await gql(step('completeOrder'), { id: o.order }, 'buyA'));
		fails(await gql(step('cancelOrder'), { id: o.order }, 'buyA'));
		await expectStays('IN_PROGRESS');

		ok(await gql(step('deliverOrder'), { id: o.order }, 'prov1'));
		// from DELIVERED: cannot start, deliver again, or cancel
		fails(await gql(step('startOrder'), { id: o.order }, 'prov1'));
		fails(await gql(step('deliverOrder'), { id: o.order }, 'prov1'));
		fails(await gql(step('cancelOrder'), { id: o.order }, 'buyA'));
		await expectStays('DELIVERED');

		ok(await gql(step('completeOrder'), { id: o.order }, 'buyA'));
		// from COMPLETED: nothing works any more
		fails(await gql(step('startOrder'), { id: o.order }, 'prov1'));
		fails(await gql(step('deliverOrder'), { id: o.order }, 'prov1'));
		fails(await gql(step('completeOrder'), { id: o.order }, 'buyA'));
		fails(await gql(step('cancelOrder'), { id: o.order }, 'buyA'));
		await expectStays('COMPLETED');
	});

	it('cancel before the provider starts: order CANCELLED, quote CANCELLED, job stays closed (CANCELLED)', async () => {
		const o = await orderFor('S-cancel');
		ok(await gql(step('cancelOrder'), { id: o.order }, 'buyA'));
		expect(await orderStatus(o.order)).toBe('CANCELLED');
		expect(await quoteStatus(o.quote)).toBe('CANCELLED');
		expect(await jobStatus(o.job)).toBe('CANCELLED');
		// nothing works on a cancelled order
		fails(await gql(step('cancelOrder'), { id: o.order }, 'buyA'));
		fails(await gql(step('startOrder'), { id: o.order }, 'prov1'));
		// the job is not open for new quotes
		const r = await gql(CREATE_QUOTE, { o: orgs.prov3.toString(), i: { quoteServiceReqId: o.job, quoteMessage: 'x', quoteAmount: 5, quoteValidUntil: new Date(Date.now() + DAY).toISOString() } }, 'prov3');
		fails(r);
		expect(await jobStatus(o.job)).toBe('CANCELLED');
	});

	it('the buyer cannot reopen an ACTIVE job by hand, and cannot cancel it outside the order', async () => {
		const o = await orderFor('S-active-job');
		fails(await gql(JOB_STATUS, { id: o.job, s: 'CANCELLED' }, 'buyA'));
		fails(await gql(JOB_STATUS, { id: o.job, s: 'COMPLETED' }, 'buyA'));
		fails(await gql(JOB_STATUS, { id: o.job, s: 'OPEN' }, 'buyA'));
		expect(await jobStatus(o.job)).toBe('ACTIVE');
	});

	it('two clicks at the same moment: only one step is applied', async () => {
		const o = await orderFor('S-race');
		const res = await Promise.all([1, 2, 3].map(() => gql(step('startOrder'), { id: o.order }, 'prov1')));
		expect(res.filter((r) => !r.errors)).toHaveLength(1);
		expect(await orderStatus(o.order)).toBe('IN_PROGRESS');

		const o2 = await orderFor('S-race2');
		const mixed = await Promise.all([gql(step('cancelOrder'), { id: o2.order }, 'buyA'), gql(step('startOrder'), { id: o2.order }, 'prov1')]);
		expect(mixed.filter((r) => !r.errors)).toHaveLength(1);
		expect(['CANCELLED', 'IN_PROGRESS']).toContain(await orderStatus(o2.order));
	});
});
