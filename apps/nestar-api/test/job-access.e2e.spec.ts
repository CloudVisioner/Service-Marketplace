/**
 * Access rules for jobs (service requests) and quotes, tested through the real GraphQL API.
 *
 * Runs only against a database whose name ends with "_test" (the local Mongo container). It DROPS that database.
 * Run: npm run test:access   (inside the API container, see ARCHITECTURE.md)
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

const PASSWORD = 'Test1234';
const id = () => new mongoose.Types.ObjectId();
const DAY = 86400000;

let app: INestApplication;
let conn: mongoose.Connection;
const token: Record<string, string> = {};
const orgs: Record<string, any> = {};
const jobs: Record<string, any> = {};
const quotes: Record<string, any> = {};

async function gql(query: string, variables: any = {}, as?: string) {
	const req = request(app.getHttpServer()).post('/graphql').set('Content-Type', 'application/json');
	if (as) req.set('Authorization', `Bearer ${token[as]}`);
	const res = await req.send({ query, variables });
	return res.body as { data?: any; errors?: Array<{ message: string; code?: string }> };
}

const LIST = `query($i:ServiceRequestInquiry!){getServiceRequests(input:$i){list{_id reqTitle reqStatus} metaCounter{total}}}`;
const ONE = `query($id:String!){getServiceRequest(requestId:$id){_id reqTitle quotes{_id quoteAmount quoteProviderOrgId}}}`;
const QUOTES = `query($id:String!){getQuotesByRequest(requestId:$id){_id quoteAmount quoteProviderOrgId}}`;
const PROVIDERS_QUOTE = `query($id:String!){getProvidersQuote(requestId:$id){_id quoteAmount}}`;

const list = async (as: string | undefined, search: any = {}) =>
	gql(LIST, { i: { page: 1, limit: 50, search } }, as);
const titles = (r: any) => (r.data?.getServiceRequests?.list || []).map((j: any) => j.reqTitle).sort();

beforeAll(async () => {
	const { dbName, uri } = getMongoConfig();
	if (!dbName.endsWith('_test')) {
		throw new Error(`Refusing to run: database "${dbName}" does not end with _test. Set MONGO_DEV to a *_test database.`);
	}
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();

	const User = conn.model('User', UserSchema) as mongoose.Model<any>;
	const Org = conn.model('Organization', OrganizationSchema) as mongoose.Model<any>;
	const Job = conn.model('ServiceRequest', ServiceRequestSchema) as mongoose.Model<any>;
	const Quote = conn.model('Quote', QuoteSchema) as mongoose.Model<any>;
	const hash = await bcrypt.hash(PASSWORD, 4);

	async function account(nick: string, role: string, orgKey: string | null, orgType?: string) {
		const userId = id();
		let orgId: any;
		if (orgKey) {
			orgId = id();
			await Org.create({ _id: orgId, organizationName: `org-${orgKey}`, orgType, orgOwnerUserId: userId, orgStatus: 'ACTIVE' });
			orgs[orgKey] = orgId;
		}
		await User.create({
			_id: userId, userNick: nick, userEmail: `${nick}@test.test`, userPassword: hash, userRole: role, userStatus: 'ACTIVE',
			userAuthType: 'EMAIL', userTotalServiceRequests: 0, userTotalQuotes: 0, userOrgCount: orgId ? 1 : 0,
			...(orgId ? { userOrganizationId: orgId } : {}),
		});
		return { userId, orgId };
	}
	const admin = await account('adm', 'ADMIN', null);
	const buyerA = await account('buyA', 'BUYER', 'A', 'BUYER');
	const buyerB = await account('buyB', 'BUYER', 'B', 'BUYER');
	await account('buyNoOrg', 'BUYER', null);
	const p1 = await account('prov1', 'PROVIDER', 'P1', 'SERVICE_PROVIDER');
	const p2 = await account('prov2', 'PROVIDER', 'P2', 'SERVICE_PROVIDER');
	await account('provNoOrg', 'PROVIDER', null);
	void admin;

	async function job(key: string, buyer: any, status: string) {
		const _id = id();
		await Job.create({
			_id, reqTitle: key, reqDescription: `${key} text`, reqBuyerOrgId: buyer.orgId, reqCreatedByUserId: buyer.userId,
			reqStatus: status, reqCategory: 'IT_AND_SOFTWARE', reqBudgetRange: '$1', reqDeadline: new Date(Date.now() + DAY),
			reqUrgency: 'NORMAL', isFlagged: false,
		});
		jobs[key] = _id.toString();
	}
	await job('A-open', buyerA, 'OPEN');
	await job('A-draft', buyerA, 'DRAFT');
	await job('A-active', buyerA, 'ACTIVE');
	await job('B-open', buyerB, 'OPEN');
	await job('B-draft', buyerB, 'DRAFT');
	await job('B-cancelled', buyerB, 'CANCELLED');

	async function quote(key: string, jobKey: string, p: any, status: string, amount: number) {
		const _id = id();
		await Quote.create({
			_id, quoteProviderOrgId: p.orgId, quoteServiceReqId: jobs[jobKey], quoteCreatedByUserId: p.userId,
			quoteMessage: key, quoteStatus: status, quoteTotalLikes: 0, quoteAmount: amount,
			quoteValidUntil: new Date(Date.now() + DAY), isFlagged: false,
		});
		quotes[key] = _id.toString();
	}
	await quote('p1-on-A-open', 'A-open', p1, 'PENDING', 111);
	await quote('p2-on-A-open', 'A-open', p2, 'PENDING', 222);
	await quote('p1-on-A-active', 'A-active', p1, 'ACCEPTED', 333);
	await quote('p2-on-B-open', 'B-open', p2, 'PENDING', 444);

	const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
	app = moduleRef.createNestApplication();
	app.useGlobalPipes(createValidationPipe()); // same input rules as main.ts
	await app.init();

	for (const nick of ['buyA', 'buyB', 'buyNoOrg', 'prov1', 'prov2', 'provNoOrg']) {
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

describe('login works for every test user', () => {
	it('has a token for each role', () => {
		for (const k of ['adm', 'buyA', 'buyB', 'prov1', 'prov2']) expect(token[k]).toBeTruthy();
	});
});

describe('logged out', () => {
	it('gets no jobs, no job by ID, no quotes', async () => {
		const l = await list(undefined);
		expect(l.errors).toBeTruthy();
		expect(l.data?.getServiceRequests).toBeFalsy();
		expect((await gql(ONE, { id: jobs['A-open'] })).errors).toBeTruthy();
		expect((await gql(QUOTES, { id: jobs['A-open'] })).errors).toBeTruthy();
		expect((await gql(PROVIDERS_QUOTE, { id: jobs['A-open'] })).errors).toBeTruthy();
	});
	it('a bad token is treated as logged out', async () => {
		token.bad = 'not.a.token';
		expect((await list('bad')).errors).toBeTruthy();
	});
});

describe('admin', () => {
	it('sees all jobs and any job by ID', async () => {
		expect(titles(await list('adm'))).toEqual(['A-active', 'A-draft', 'A-open', 'B-cancelled', 'B-draft', 'B-open']);
		for (const k of Object.keys(jobs)) {
			expect((await gql(ONE, { id: jobs[k] }, 'adm')).data.getServiceRequest.reqTitle).toBe(k);
		}
	});
	it('sees all quotes on a job', async () => {
		const r = await gql(ONE, { id: jobs['A-open'] }, 'adm');
		expect(r.data.getServiceRequest.quotes).toHaveLength(2);
	});
});

describe('buyer', () => {
	it('sees only jobs of their own organization (every status)', async () => {
		expect(titles(await list('buyA'))).toEqual(['A-active', 'A-draft', 'A-open']);
		expect(titles(await list('buyB'))).toEqual(['B-cancelled', 'B-draft', 'B-open']);
	});
	it('a buyer without an organization sees nothing', async () => {
		expect(titles(await list('buyNoOrg'))).toEqual([]);
	});
	it('cannot widen the list with filters', async () => {
		// asking for the other buyer's organization
		const other = await list('buyA', { reqBuyerOrgId: orgs.B.toString() });
		expect(titles(other)).toEqual([]);
		expect(other.data.getServiceRequests.metaCounter?.[0]?.total ?? 0).toBe(0);
		// status filter still stays inside own jobs
		expect(titles(await list('buyA', { reqStatus: 'DRAFT' }))).toEqual(['A-draft']);
		expect(titles(await list('buyA', { reqStatus: 'CANCELLED' }))).toEqual([]);
		// text search does not find the other buyer's jobs
		expect(titles(await list('buyA', { text: 'B-draft' }))).toEqual([]);
		expect(titles(await list('buyA', { text: 'draft' }))).toEqual(['A-draft']);
	});
	it('counter matches what the buyer may see', async () => {
		const r = await list('buyA');
		expect(r.data.getServiceRequests.metaCounter[0].total).toBe(3);
	});
	it('opens own job by ID', async () => {
		const r = await gql(ONE, { id: jobs['A-draft'] }, 'buyA');
		expect(r.data.getServiceRequest.reqTitle).toBe('A-draft');
	});
	it("cannot open another buyer's job by ID: answers the same as a job that does not exist", async () => {
		const missing = await gql(ONE, { id: id().toString() }, 'buyA');
		for (const k of ['B-open', 'B-draft', 'B-cancelled']) {
			const r = await gql(ONE, { id: jobs[k] }, 'buyA');
			expect(r.data?.getServiceRequest).toBeFalsy();
			expect(r.errors?.[0].message).toBe(missing.errors?.[0].message);
			expect(r.errors?.[0].code).toBe(missing.errors?.[0].code);
		}
	});
	it('sees all quotes on their own job', async () => {
		const r = await gql(ONE, { id: jobs['A-open'] }, 'buyA');
		expect(r.data.getServiceRequest.quotes.map((q: any) => q.quoteAmount).sort()).toEqual([111, 222]);
		const q2 = await gql(QUOTES, { id: jobs['A-open'] }, 'buyA');
		expect(q2.data.getQuotesByRequest).toHaveLength(2);
		const q3 = await gql(PROVIDERS_QUOTE, { id: jobs['A-open'] }, 'buyA');
		expect(q3.data.getProvidersQuote).toHaveLength(2);
	});
	it("cannot read quotes on another buyer's job (even an OPEN one)", async () => {
		const missing = await gql(QUOTES, { id: id().toString() }, 'buyA');
		for (const k of ['B-open', 'B-draft']) {
			for (const [q, name] of [[QUOTES, 'getQuotesByRequest'], [PROVIDERS_QUOTE, 'getProvidersQuote']] as const) {
				const r = await gql(q, { id: jobs[k] }, 'buyA');
				expect(r.data?.[name]).toBeFalsy();
				expect(r.errors?.[0].message).toBe(missing.errors?.[0].message);
			}
		}
	});
});

describe('provider', () => {
	it('sees OPEN jobs plus jobs where their organization sent a quote', async () => {
		// prov1: OPEN = A-open, B-open; quoted = A-open, A-active
		expect(titles(await list('prov1'))).toEqual(['A-active', 'A-open', 'B-open']);
		// prov2: OPEN = A-open, B-open; quoted = A-open, B-open
		expect(titles(await list('prov2'))).toEqual(['A-open', 'B-open']);
	});
	it('a provider without an organization sees only OPEN jobs', async () => {
		expect(titles(await list('provNoOrg'))).toEqual(['A-open', 'B-open']);
	});
	it('never sees DRAFT or CANCELLED jobs, whatever filter is used', async () => {
		expect(titles(await list('prov1', { reqStatus: 'DRAFT' }))).toEqual([]);
		expect(titles(await list('prov1', { reqStatus: 'CANCELLED' }))).toEqual([]);
		expect(titles(await list('prov1', { text: 'draft' }))).toEqual([]);
		expect(titles(await list('prov1', { reqBuyerOrgId: orgs.A.toString() }))).toEqual(['A-active', 'A-open']);
		expect(titles(await list('prov2', { reqStatus: 'ACTIVE' }))).toEqual([]);
	});
	it('counter matches what the provider may see', async () => {
		const r = await list('prov1');
		expect(r.data.getServiceRequests.metaCounter[0].total).toBe(3);
		const r2 = await list('prov2', { reqStatus: 'ACTIVE' });
		expect(r2.data.getServiceRequests.metaCounter?.[0]?.total ?? 0).toBe(0);
	});
	it('opens an OPEN job by ID and a quoted job by ID', async () => {
		expect((await gql(ONE, { id: jobs['B-open'] }, 'prov1')).data.getServiceRequest.reqTitle).toBe('B-open');
		expect((await gql(ONE, { id: jobs['A-active'] }, 'prov1')).data.getServiceRequest.reqTitle).toBe('A-active');
	});
	it('cannot open a draft, a cancelled job, or an ACTIVE job they did not quote: same answer as "does not exist"', async () => {
		const missing = await gql(ONE, { id: id().toString() }, 'prov2');
		for (const k of ['A-draft', 'B-draft', 'B-cancelled', 'A-active']) {
			const r = await gql(ONE, { id: jobs[k] }, 'prov2');
			expect(r.data?.getServiceRequest).toBeFalsy();
			expect(r.errors?.[0].message).toBe(missing.errors?.[0].message);
			expect(r.errors?.[0].code).toBe(missing.errors?.[0].code);
		}
	});
	it('sees only their own quote on a job (list of quotes and inside the job)', async () => {
		const one = await gql(ONE, { id: jobs['A-open'] }, 'prov1');
		expect(one.data.getServiceRequest.quotes.map((q: any) => q.quoteAmount)).toEqual([111]);
		const q = await gql(QUOTES, { id: jobs['A-open'] }, 'prov2');
		expect(q.data.getQuotesByRequest.map((x: any) => x.quoteAmount)).toEqual([222]);
	});
	it('sees no quotes on an OPEN job where they have not quoted', async () => {
		const one = await gql(ONE, { id: jobs['B-open'] }, 'prov1');
		expect(one.data.getServiceRequest.quotes).toEqual([]);
		const q = await gql(QUOTES, { id: jobs['B-open'] }, 'prov1');
		expect(q.data.getQuotesByRequest).toEqual([]);
	});
	it('cannot read quotes of a job they cannot see', async () => {
		const r = await gql(QUOTES, { id: jobs['A-draft'] }, 'prov1');
		expect(r.data?.getQuotesByRequest).toBeFalsy();
		expect(r.errors).toBeTruthy();
	});
	it('cannot use the buyer-only quote list', async () => {
		const r = await gql(PROVIDERS_QUOTE, { id: jobs['A-open'] }, 'prov1');
		expect(r.errors).toBeTruthy();
	});
});
