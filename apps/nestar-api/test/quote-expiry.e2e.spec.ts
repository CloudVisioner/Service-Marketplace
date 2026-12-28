/**
 * Quote expiry: the rule itself, the API (accept must fail on an expired quote even if the batch has not run),
 * and the batch job (marks only expired PENDING quotes, safe to run twice).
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
import { isQuoteExpired, quoteExpiresAt } from '../src/libs/quote-expiry';
import { BatchService } from '../../nestar-batch/src/batch.service';
import UserSchema from '../src/schemas/User.model';
import OrganizationSchema from '../src/schemas/Organization.model';
import ServiceRequestSchema from '../src/schemas/ServiceRequest.model';
import QuoteSchema from '../src/schemas/Quote.model';
import OrderSchema from '../src/schemas/Order.model';

const PASSWORD = 'Test1234';
const id = () => new mongoose.Types.ObjectId();
const DAY = 86400000;
const HOUR = 3600000;
const EXPIRED_MESSAGE = 'This quote has expired';

describe('the expiry rule (no database)', () => {
	const now = new Date('2026-06-15T12:00:00.000Z');
	const created = (daysAgo: number) => new Date(now.getTime() - daysAgo * DAY);

	it('a quote with a date: not expired just before it, expired just after it', () => {
		const validUntil = new Date(now.getTime() + 1);
		expect(isQuoteExpired({ quoteValidUntil: validUntil, createdAt: created(1) }, now)).toBe(false);
		expect(isQuoteExpired({ quoteValidUntil: new Date(now.getTime() - 1), createdAt: created(1) }, now)).toBe(true);
	});
	it('the date wins over the 14 days (a long-valid quote older than 14 days is still valid)', () => {
		expect(isQuoteExpired({ quoteValidUntil: new Date(now.getTime() + DAY), createdAt: created(30) }, now)).toBe(false);
	});
	it('a quote without a date expires 14 days after it was sent', () => {
		expect(quoteExpiresAt({ createdAt: created(0) })!.getTime() - created(0).getTime()).toBe(14 * DAY);
		expect(isQuoteExpired({ quoteValidUntil: null, createdAt: new Date(now.getTime() - 14 * DAY + 1) }, now)).toBe(false);
		expect(isQuoteExpired({ quoteValidUntil: null, createdAt: new Date(now.getTime() - 14 * DAY - 1) }, now)).toBe(true);
		expect(isQuoteExpired({ createdAt: created(1) }, now)).toBe(false);
	});
	it('a quote with no date and no createdAt is not treated as expired', () => {
		expect(isQuoteExpired({}, now)).toBe(false);
	});
});

let app: INestApplication;
let conn: mongoose.Connection;
let Job: mongoose.Model<any>, Quote: mongoose.Model<any>, Order: mongoose.Model<any>;
let batch: BatchService;
const token: Record<string, string> = {};
const orgs: Record<string, any> = {};
const users: Record<string, any> = {};

async function gql(query: string, variables: any = {}, as?: string) {
	const req = request(app.getHttpServer()).post('/graphql').set('Content-Type', 'application/json');
	if (as) req.set('Authorization', `Bearer ${token[as]}`);
	const res = await req.send({ query, variables });
	return res.body as { data?: any; errors?: Array<{ message: string; code?: string }> };
}
const ACCEPT = `mutation($id:String!){acceptQuote(quoteId:$id){order{_id orderStatus} quote{quoteStatus}}}`;
const UPDATE_QUOTE = `mutation($i:QuoteUpdate!){updateQuote(input:$i){_id quoteValidUntil}}`;
const CREATE_QUOTE = `mutation($o:String!,$i:QuoteInput!){createQuote(orgId:$o,input:$i){_id}}`;

async function newJob(title: string, status = 'OPEN') {
	const _id = id();
	await Job.create({
		_id, reqTitle: title, reqDescription: `${title} text`, reqBuyerOrgId: orgs.buyA, reqCreatedByUserId: users.buyA,
		reqStatus: status, reqCategory: 'IT_AND_SOFTWARE', reqBudgetRange: '$1', reqDeadline: new Date(Date.now() + DAY),
		reqUrgency: 'NORMAL', isFlagged: false,
	});
	return _id.toString();
}
/** Insert straight into the collection, so we can set createdAt and leave out quoteValidUntil. */
async function rawQuote(jobId: string, opts: { validUntil?: Date | null; createdAt?: Date; status?: string; prov?: string }) {
	const _id = id();
	const doc: any = {
		_id, quoteProviderOrgId: orgs[opts.prov || 'prov1'], quoteServiceReqId: new mongoose.Types.ObjectId(jobId),
		quoteCreatedByUserId: users[opts.prov || 'prov1'], quoteMessage: 'm', quoteStatus: opts.status || 'PENDING',
		quoteTotalLikes: 0, quoteAmount: 100, isFlagged: false, createdAt: opts.createdAt || new Date(), updatedAt: new Date(),
	};
	if (opts.validUntil !== undefined && opts.validUntil !== null) doc.quoteValidUntil = opts.validUntil;
	await Quote.collection.insertOne(doc);
	return _id.toString();
}
const quoteStatus = async (q: string) => ((await Quote.findById(q).lean()) as any).quoteStatus;
const jobStatus = async (j: string) => ((await Job.findById(j).lean()) as any).reqStatus;

beforeAll(async () => {
	const { dbName, uri } = getMongoConfig();
	if (!dbName.endsWith('_test')) throw new Error(`Refusing to run: database "${dbName}" does not end with _test.`);
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	const User = conn.model('User', UserSchema) as mongoose.Model<any>;
	const Org = conn.model('Organization', OrganizationSchema) as mongoose.Model<any>;
	Job = conn.model('ServiceRequest', ServiceRequestSchema) as mongoose.Model<any>;
	Quote = conn.model('Quote', QuoteSchema) as mongoose.Model<any>;
	Order = conn.model('Order', OrderSchema) as mongoose.Model<any>;
	await Order.syncIndexes();
	const hash = await bcrypt.hash(PASSWORD, 4);

	async function account(nick: string, role: string, orgType: string) {
		const userId = id();
		const orgId = id();
		users[nick] = userId;
		orgs[nick] = orgId;
		await Org.create({ _id: orgId, organizationName: `org-${nick}`, orgType, orgOwnerUserId: userId, orgStatus: 'ACTIVE' });
		await User.create({
			_id: userId, userNick: nick, userEmail: `${nick}@test.test`, userPassword: hash, userRole: role, userStatus: 'ACTIVE',
			userAuthType: 'EMAIL', userTotalServiceRequests: 0, userTotalQuotes: 0, userOrgCount: 1, userOrganizationId: orgId,
		});
	}
	await account('buyA', 'BUYER', 'BUYER');
	await account('prov1', 'PROVIDER', 'SERVICE_PROVIDER');
	await account('prov2', 'PROVIDER', 'SERVICE_PROVIDER');

	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	app = moduleRef.createNestApplication();
	app.useGlobalPipes(createValidationPipe());
	await app.init();
	batch = new BatchService(Quote as any, conn);

	for (const nick of ['buyA', 'prov1', 'prov2']) {
		const r = await gql(`mutation($i:LoginInput!){login(input:$i){accessToken}}`, { i: { userNick: nick, userPassword: PASSWORD } });
		token[nick] = r.data?.login?.accessToken;
	}
}, 120000);

afterAll(async () => {
	await app?.close();
	await conn?.close();
});

describe('accepting a quote: the server checks the date', () => {
	it('just before the date: accepted', async () => {
		const job = await newJob('E-before');
		const q = await rawQuote(job, { validUntil: new Date(Date.now() + 60 * 1000) });
		const r = await gql(ACCEPT, { id: q }, 'buyA');
		expect(r.errors).toBeUndefined();
		expect(r.data.acceptQuote.order.orderStatus).toBe('NEW');
		expect(await quoteStatus(q)).toBe('ACCEPTED');
	});

	it('just after the date, even though the batch has not run: refused, nothing changes', async () => {
		const job = await newJob('E-after');
		const q = await rawQuote(job, { validUntil: new Date(Date.now() - 1000) });
		expect(await quoteStatus(q)).toBe('PENDING'); // the batch has not run
		const r = await gql(ACCEPT, { id: q }, 'buyA');
		expect(r.errors?.[0].message).toBe(EXPIRED_MESSAGE);
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(0);
		expect(await jobStatus(job)).toBe('OPEN'); // the job is not closed by a failed accept
	});

	it('the refused quote is marked EXPIRED, and accepting it again gives the same message', async () => {
		const job = await newJob('E-after2');
		const q = await rawQuote(job, { validUntil: new Date(Date.now() - 1000) });
		await gql(ACCEPT, { id: q }, 'buyA');
		expect(await quoteStatus(q)).toBe('EXPIRED');
		const again = await gql(ACCEPT, { id: q }, 'buyA');
		expect(again.errors?.[0].message).toBe(EXPIRED_MESSAGE);
	});

	it('an expired quote does not block a valid quote on the same job', async () => {
		const job = await newJob('E-two');
		const bad = await rawQuote(job, { validUntil: new Date(Date.now() - HOUR), prov: 'prov1' });
		const good = await rawQuote(job, { validUntil: new Date(Date.now() + HOUR), prov: 'prov2' });
		fails(await gql(ACCEPT, { id: bad }, 'buyA'));
		const r = await gql(ACCEPT, { id: good }, 'buyA');
		expect(r.errors).toBeUndefined();
		expect(await jobStatus(job)).toBe('ACTIVE');
	});

	it('no date: valid until 14 days after it was sent', async () => {
		const jobA = await newJob('E-nodate-ok');
		const ok = await rawQuote(jobA, { createdAt: new Date(Date.now() - 13 * DAY) });
		expect((await gql(ACCEPT, { id: ok }, 'buyA')).errors).toBeUndefined();

		const jobB = await newJob('E-nodate-old');
		const old = await rawQuote(jobB, { createdAt: new Date(Date.now() - 15 * DAY) });
		const r = await gql(ACCEPT, { id: old }, 'buyA');
		expect(r.errors?.[0].message).toBe(EXPIRED_MESSAGE);
		expect(await jobStatus(jobB)).toBe('OPEN');
	});

	it('an already accepted quote with a past date is still ACCEPTED (and cannot be accepted again)', async () => {
		const job = await newJob('E-accepted');
		const q = await rawQuote(job, { validUntil: new Date(Date.now() + 60 * 1000) });
		expect((await gql(ACCEPT, { id: q }, 'buyA')).errors).toBeUndefined();
		await Quote.updateOne({ _id: q }, { quoteValidUntil: new Date(Date.now() - DAY) });
		await batch.expireQuotes();
		expect(await quoteStatus(q)).toBe('ACCEPTED');
		expect((await gql(ACCEPT, { id: q }, 'buyA')).errors).toBeTruthy();
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(1);
	});
});

describe('quote dates are checked when a provider sends or edits a quote', () => {
	it('a valid-until date in the past is refused on create and on update', async () => {
		const job = await newJob('E-create');
		const past = new Date(Date.now() - DAY).toISOString();
		const future = new Date(Date.now() + DAY).toISOString();
		const input = (d: string) => ({ quoteServiceReqId: job, quoteMessage: 'hello', quoteAmount: 10, quoteValidUntil: d });
		expect((await gql(CREATE_QUOTE, { o: orgs.prov1.toString(), i: input(past) }, 'prov1')).errors).toBeTruthy();
		const ok = await gql(CREATE_QUOTE, { o: orgs.prov1.toString(), i: input(future) }, 'prov1');
		expect(ok.errors).toBeUndefined();
		const upd = await gql(UPDATE_QUOTE, { i: { quoteId: ok.data.createQuote._id, quoteValidUntil: past } }, 'prov1');
		expect(upd.errors).toBeTruthy();
	});

	it('an expired quote cannot be edited (no reviving it by moving the date)', async () => {
		const job = await newJob('E-revive');
		const q = await rawQuote(job, { validUntil: new Date(Date.now() - 1000) });
		const r = await gql(UPDATE_QUOTE, { i: { quoteId: q, quoteValidUntil: new Date(Date.now() + DAY).toISOString() } }, 'prov1');
		expect(r.errors?.[0].message).toBe(EXPIRED_MESSAGE);
	});
});

describe('the batch job', () => {
	it('marks only expired PENDING quotes, never accepted, rejected or cancelled ones, and is safe to run twice', async () => {
		await Quote.deleteMany({});
		const job = await newJob('B-job');
		const past = new Date(Date.now() - 2 * DAY);
		const future = new Date(Date.now() + 2 * DAY);

		const expiredPending = await rawQuote(job, { validUntil: past });
		const validPending = await rawQuote(job, { validUntil: future });
		const noDateOld = await rawQuote(job, { createdAt: new Date(Date.now() - 15 * DAY) });
		const noDateNew = await rawQuote(job, { createdAt: new Date(Date.now() - 5 * DAY) });
		const accepted = await rawQuote(job, { validUntil: past, status: 'ACCEPTED' });
		const rejected = await rawQuote(job, { validUntil: past, status: 'REJECTED' });
		const cancelled = await rawQuote(job, { validUntil: past, status: 'CANCELLED' });
		const alreadyExpired = await rawQuote(job, { validUntil: past, status: 'EXPIRED' });

		expect(await batch.expireQuotes()).toBe(2); // expiredPending + noDateOld
		expect(await quoteStatus(expiredPending)).toBe('EXPIRED');
		expect(await quoteStatus(noDateOld)).toBe('EXPIRED');
		expect(await quoteStatus(validPending)).toBe('PENDING');
		expect(await quoteStatus(noDateNew)).toBe('PENDING');
		expect(await quoteStatus(accepted)).toBe('ACCEPTED');
		expect(await quoteStatus(rejected)).toBe('REJECTED');
		expect(await quoteStatus(cancelled)).toBe('CANCELLED');
		expect(await quoteStatus(alreadyExpired)).toBe('EXPIRED');

		// second run: nothing left to change
		expect(await batch.expireQuotes()).toBe(0);
		expect(await quoteStatus(validPending)).toBe('PENDING');
	});

	it('does not change the job or create orders', async () => {
		const job = await newJob('B-job2');
		await rawQuote(job, { validUntil: new Date(Date.now() - DAY) });
		await batch.expireQuotes();
		expect(await jobStatus(job)).toBe('OPEN');
		expect(await Order.countDocuments({ orderServiceReqId: job })).toBe(0);
	});

	it('uses the time it is given (just before / just after)', async () => {
		await Quote.deleteMany({});
		const job = await newJob('B-job3');
		const validUntil = new Date('2030-01-01T00:00:00.000Z');
		const q = await rawQuote(job, { validUntil });
		expect(await batch.expireQuotes(new Date(validUntil.getTime() - 1))).toBe(0);
		expect(await quoteStatus(q)).toBe('PENDING');
		expect(await batch.expireQuotes(new Date(validUntil.getTime() + 1))).toBe(1);
		expect(await quoteStatus(q)).toBe('EXPIRED');
	});
});

function fails(r: any) {
	expect(r.errors?.length).toBeGreaterThan(0);
}
