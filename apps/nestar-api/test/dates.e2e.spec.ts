/**
 * Every date the app lets a user type: quote valid-until, request deadline, admin "created between" filters.
 * Runs only on a database whose name ends with "_test" (it DROPS that database). Run: npm run test:access
 */
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request = require('supertest');
import * as mongoose from 'mongoose';
import { AppModule } from '../src/app.module';
import { createValidationPipe } from '../src/validation-pipe';
import { getMongoConfig } from '../src/database/mongo-config';

let app: INestApplication;
let conn: mongoose.Connection;
const DAY = 86400000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();
const FIVE_DIGITS = '22222-01-01T00:00:00.000Z';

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
const error = async (query: string, variables: any, token: string) => (await gql(query, variables, token)).errors?.[0]?.message ?? '';

type Who = { token: string; orgId: string };
async function signUp(nick: string, role: 'BUYER' | 'PROVIDER'): Promise<Who> {
	const res = await gql('mutation($i:SignupInput!){signup(input:$i){accessToken}}', { i: { userEmail: `${nick}@x.test`, userNick: nick, userPassword: 'secret123', userRole: role } });
	expect(res.errors?.[0]?.message).toBeUndefined();
	return { token: res.data.signup.accessToken, orgId: '' };
}

const CREATE_JOB = 'mutation($i:ServiceRequestInput!){createServiceRequest(input:$i){_id}}';
const UPDATE_JOB = 'mutation($i:ServiceRequestUpdate!){updateServiceRequest(input:$i){_id}}';
const CREATE_QUOTE = 'mutation($o:String!,$i:QuoteInput!){createQuote(orgId:$o,input:$i){_id}}';
const UPDATE_QUOTE = 'mutation($i:QuoteUpdate!){updateQuote(input:$i){_id}}';

let buyer: Who, prov: Who, admin: Who;
let jobCount = 0;
const jobInput = (deadline: string) => ({
	i: { reqTitle: `Dates job ${++jobCount}`, reqDescription: 'text', reqBuyerOrgId: buyer.orgId, reqCategory: 'BUSINESS_SERVICES', reqBudgetRange: '$300', reqDeadline: deadline, reqStatus: 'OPEN' },
});
const newJob = async (deadline = inDays(30)) => (await ok(CREATE_JOB, jobInput(deadline), buyer.token))._id as string;
const quoteInput = (jobId: string, validUntil: string) => ({ o: prov.orgId, i: { quoteServiceReqId: jobId, quoteMessage: 'We can', quoteAmount: 10, quoteValidUntil: validUntil } });

beforeAll(async () => {
	const { uri, dbName } = getMongoConfig();
	if (!dbName.endsWith('_test')) throw new Error(`Refusing to run: "${dbName}" does not end with _test`);
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
	app.useGlobalPipes(createValidationPipe());
	await app.init();

	buyer = await signUp('datebuyer', 'BUYER');
	prov = await signUp('dateprov', 'PROVIDER');
	admin = await signUp('dateadmin', 'BUYER');
	await conn.collection('users').updateOne({ userNick: 'dateadmin' }, { $set: { userRole: 'ADMIN' } });
	buyer.orgId = (await ok('mutation($i:BuyerOrganizationInput!){createOrUpdateBuyerOrganization(input:$i){_id}}', { i: { organizationName: 'Date Buyer', organizationDescription: 'x', organizationIndustry: 'IT', organizationLocation: 'Seoul' } }, buyer.token))._id;
	prov.orgId = (await ok('mutation($i:ProviderOrganizationInput!){createProviderOrgProf(input:$i){_id}}', { i: { organizationName: 'Date Provider', organizationDescription: 'x', organizationCountry: 'South Korea', organizationCategories: ['BUSINESS_SERVICES'] } }, prov.token))._id;
}, 120000);

afterAll(async () => {
	await conn.dropDatabase();
	await conn.close();
	await app.close();
});

describe('quote valid-until', () => {
	const bad = [
		['not a date', 'soon', /date|DateTime/i],
		['a 5-digit year', FIVE_DIGITS, /date/i],
		['the past', inDays(-1), /in the future/],
		['more than 90 days ahead', inDays(91), /90 days/],
		['after the request deadline', inDays(33), /request's deadline/],
	] as const;

	it.each(bad)('create refuses %s', async (_name, value, message) => {
		const job = await newJob(_name === 'more than 90 days ahead' ? inDays(300) : inDays(30));
		expect(await error(CREATE_QUOTE, quoteInput(job, value), prov.token)).toMatch(message);
		expect(await conn.collection('quotes').countDocuments({ quoteServiceReqId: new mongoose.Types.ObjectId(job) })).toBe(0);
	});

	it('update refuses the same values and keeps the old date', async () => {
		const job = await newJob(inDays(30));
		const quote = (await ok(CREATE_QUOTE, quoteInput(job, inDays(14)), prov.token))._id;
		const before = (await conn.collection('quotes').findOne({ _id: new mongoose.Types.ObjectId(quote) }))!.quoteValidUntil;
		for (const [, value, message] of bad) {
			const input = { quoteId: quote, quoteValidUntil: value === bad[3][1] ? inDays(91) : value };
			expect(await error(UPDATE_QUOTE, { i: input }, prov.token)).toMatch(message === bad[3][2] ? /90 days|deadline/ : message);
		}
		expect((await conn.collection('quotes').findOne({ _id: new mongoose.Types.ObjectId(quote) }))!.quoteValidUntil).toEqual(before);
		await ok(UPDATE_QUOTE, { i: { quoteId: quote, quoteValidUntil: inDays(20) } }, prov.token);
	});
});

describe('request deadline', () => {
	const bad = [
		['not a date', 'soon'],
		['a 5-digit year', FIVE_DIGITS],
		['the past', inDays(-2)],
		['more than 2 years ahead', inDays(800)],
	] as const;

	it.each(bad)('post and edit refuse %s', async (_name, value) => {
		expect(await error(CREATE_JOB, jobInput(value), buyer.token)).toMatch(/date|deadline/i);
		const job = await newJob();
		expect(await error(UPDATE_JOB, { i: { _id: job, reqDeadline: value } }, buyer.token)).toMatch(/date|deadline/i);
	});
});

describe('admin "created between" filters', () => {
	const lists = [
		['getAllServiceRequests', 'GetAllServiceRequestsInput'],
		['getAllQuotes', 'GetAllQuotesInput'],
		['getAllOrders', 'GetAllOrdersInput'],
	] as const;
	const run = (name: string, type: string, search: any) =>
		gql(`query($i:${type}!){${name}(input:$i){list{_id}}}`, { i: { page: 1, limit: 100, search } }, admin.token);

	it.each(lists)('%s refuses bad dates', async (name, type) => {
		for (const value of ['soon', FIVE_DIGITS, inDays(10), '1990-01-01T00:00:00.000Z']) {
			expect((await run(name, type, { createdAtFrom: value })).errors?.[0]?.message).toBeTruthy();
		}
		expect((await run(name, type, { createdAtFrom: inDays(-1), createdAtTo: inDays(1) })).errors).toBeUndefined();
	});

	it('the service request filter really filters', async () => {
		const all = await run('getAllServiceRequests', 'GetAllServiceRequestsInput', {});
		const old = await run('getAllServiceRequests', 'GetAllServiceRequestsInput', { createdAtTo: inDays(-5) });
		expect(all.data.getAllServiceRequests.list.length).toBeGreaterThan(0);
		expect(old.data.getAllServiceRequests.list).toEqual([]);
	});
});
