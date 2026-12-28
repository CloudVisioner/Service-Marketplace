/**
 * The admin side through the real GraphQL API: who may call it, suspension, hiding, admin safety and every admin action.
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
import { createAdmin } from '../src/libs/create-admin';
import UserSchema from '../src/schemas/User.model';

let app: INestApplication;
let conn: mongoose.Connection;
const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const PASSWORD = 'secret123';
const ADMIN_PASSWORD = 'admin-secret-123';
const SUSPENDED = 'Your account is suspended. Contact support.';
const UNAVAILABLE = 'This company is not available right now.';

async function gql(query: string, variables: any = {}, token?: string) {
	const req = request(app.getHttpServer()).post('/graphql').set('Content-Type', 'application/json');
	if (token) req.set('Authorization', `Bearer ${token}`);
	return (await req.send({ query, variables })).body as { data?: any; errors?: Array<{ message: string; extensions?: any }> };
}
async function ok(query: string, variables: any, token: string) {
	const res = await gql(query, variables, token);
	expect(res.errors?.[0]?.message).toBeUndefined();
	return res.data[Object.keys(res.data)[0]];
}
const error = async (query: string, variables: any, token?: string) => (await gql(query, variables, token)).errors?.[0]?.message ?? '';

const LOGIN = 'mutation($i:LoginInput!){login(input:$i){_id accessToken}}';
const ADMIN_LOGIN = 'mutation($i:AdminLoginInput!){adminLogin(input:$i){token user{_id role}}}';
const CREATE_JOB = 'mutation($i:ServiceRequestInput!){createServiceRequest(input:$i){_id}}';
const CREATE_QUOTE = 'mutation($o:String!,$i:QuoteInput!){createQuote(orgId:$o,input:$i){_id}}';
const ACCEPT = 'mutation($id:String!){acceptQuote(quoteId:$id){order{_id}}}';
const SEND = 'mutation($i:ChatSendInput!){sendChatMessage(input:$i){_id}}';
const CHAT = 'query($id:String!){getChatConversation(quoteId:$id){canSend messages{text}}}';
const JOBS = 'query($i:ServiceRequestInquiry!){getServiceRequests(input:$i){list{_id reqTitle isHidden}}}';
const QUOTES_OF = 'query($id:String!){getQuotesByRequest(requestId:$id){_id isHidden}}';
const PROVIDER_QUOTES = 'query($id:String!){getProvidersQuote(requestId:$id){_id}}';
const PROFILE = 'query($id:String!){getProviderDetail(orgId:$id){reviewsCount orgAverageRating orgReviews{comment}}}';
const RATE = 'mutation($i:RateOrganizationInput!){rateOrganization(input:$i){reviewsCount}}';

const USERS = 'query($i:GetAllUsersInput!){getAllUsers(input:$i){list{_id userNick userRole userStatus organizationName isDemo} metaCounter{total}}}';
const ORGS = 'query($i:GetAllOrganizationsInput!){getAllOrganizations(input:$i){list{_id organizationName organizationStatus requestCount quoteCount orderCount} metaCounter{total}}}';
const REQUESTS = 'query($i:GetAllServiceRequestsInput!){getAllServiceRequests(input:$i){list{_id reqTitle reqStatus isHidden isDemo} metaCounter{total}}}';
const QUOTES = 'query($i:GetAllQuotesInput!){getAllQuotes(input:$i){list{_id isDemo quoteStatus isHidden quoteProviderOrgData{organizationName}} metaCounter{total}}}';
const ORDERS = 'query($i:GetAllOrdersInput!){getAllOrders(input:$i){list{_id isDemo orderStatus orderBuyerOrgData{organizationName} orderProviderOrgData{organizationName}} metaCounter{total}}}';
const REVIEWS = 'query($i:GetAllReviewsInput!){getAllReviews(input:$i){list{_id comment organizationName authorNick isHidden} metaCounter{total}}}';
const STATS = '{getDashboardStatistics{buyers providers newUsersWeek requestsTotal requestsWeek ordersTotal ordersWeek openMessages activeDemos recentOrders{_id orderBuyerOrgData{organizationName}} recentServiceRequests{_id}}}';
const HIDE = 'mutation($t:HideableContent!,$id:String!,$h:Boolean!){setContentHidden(type:$t,id:$id,hidden:$h){success}}';
const SUSPEND = 'mutation($id:String!){suspendUser(userId:$id){userStatus}}';
const ACTIVATE = 'mutation($id:String!){activateUser(userId:$id){userStatus}}';
const SET_ADMIN = 'mutation($id:String!,$m:Boolean!){setUserAdmin(userId:$id,makeAdmin:$m){userRole}}';
const SUSPEND_ORG = 'mutation($id:String!){suspendOrganization(organizationId:$id){organizationStatus}}';
const ACTIVATE_ORG = 'mutation($id:String!){activateOrganization(organizationId:$id){organizationStatus}}';
const ORDER_STATUS = 'mutation($i:ChangeOrderStatusInput!){changeOrderStatus(input:$i){orderStatus}}';

const all = (search: any = {}) => ({ i: { page: 1, limit: 100, search } });

type Who = { token: string; id: string; orgId: string; nick: string };
async function signUp(nick: string, role: 'BUYER' | 'PROVIDER'): Promise<Who> {
	const res = await gql('mutation($i:SignupInput!){signup(input:$i){accessToken user{_id}}}', {
		i: { userEmail: `${nick}@x.test`, userNick: nick, userPassword: PASSWORD, userRole: role },
	});
	expect(res.errors?.[0]?.message).toBeUndefined();
	return { token: res.data.signup.accessToken, id: res.data.signup.user._id, orgId: '', nick };
}
async function createOrg(who: Who, name: string, orgType: 'BUYER' | 'SERVICE_PROVIDER') {
	const org =
		orgType === 'BUYER'
			? await ok('mutation($i:BuyerOrganizationInput!){createOrUpdateBuyerOrganization(input:$i){_id}}', { i: { organizationName: name, organizationDescription: 'x', organizationIndustry: 'IT', organizationLocation: 'Seoul' } }, who.token)
			: await ok('mutation($i:ProviderOrganizationInput!){createProviderOrgProf(input:$i){_id}}', { i: { organizationName: name, organizationDescription: 'x', organizationCountry: 'South Korea', organizationCategories: ['BUSINESS_SERVICES'], organizationSubCategories: ['FINANCIAL_AND_LEGAL'] } }, who.token);
	who.orgId = org._id;
}
const jobInput = (who: Who, title: string) => ({
	i: { reqTitle: title, reqDescription: 'text', reqBuyerOrgId: who.orgId, reqCategory: 'BUSINESS_SERVICES', reqSubCategory: 'FINANCIAL_AND_LEGAL', reqBudgetRange: '$300', reqDeadline: inDays(30), reqStatus: 'OPEN' },
});
const quoteInput = (who: Who, jobId: string) => ({ o: who.orgId, i: { quoteServiceReqId: jobId, quoteMessage: 'We can do it', quoteAmount: 250, quoteValidUntil: inDays(14) } });
const newJob = async (buyer: Who, title: string) => (await ok(CREATE_JOB, jobInput(buyer, title), buyer.token))._id as string;
const newQuote = async (provider: Who, jobId: string) => (await ok(CREATE_QUOTE, quoteInput(provider, jobId), provider.token))._id as string;
const chat = (quoteId: string, who: Who) => ({ i: { quoteId, text: `hello from ${who.nick}` } });
const openJobs = async (who: Who) => (await ok(JOBS, { i: { page: 1, limit: 100, search: {} } }, who.token)).list.map((j: any) => j.reqTitle) as string[];
const users = () => conn.model('AdminTestUser', UserSchema, 'users') as any;

let admin: { token: string; id: string };
let buyer: Who, buyer2: Who, prov: Who, prov2: Who;
let demoToken: string;

beforeAll(async () => {
	process.env.DEMO_MODE = 'true';
	const { uri, dbName } = getMongoConfig();
	if (!dbName.endsWith('_test')) throw new Error(`Refusing to run: "${dbName}" does not end with _test`);
	conn = await mongoose.createConnection(uri).asPromise();
	await conn.dropDatabase();
	const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
	app = module.createNestApplication();
	app.useGlobalPipes(createValidationPipe());
	app.useWebSocketAdapter(new WsAdapter(app));
	await app.listen(0);

	buyer = await signUp('admbuyer', 'BUYER');
	buyer2 = await signUp('admbuyer2', 'BUYER');
	prov = await signUp('admprov', 'PROVIDER');
	prov2 = await signUp('admprov2', 'PROVIDER');
	await createOrg(buyer, 'Adm Buyer Co', 'BUYER');
	await createOrg(buyer2, 'Second Buyer Co', 'BUYER');
	await createOrg(prov, 'Adm Provider Co', 'SERVICE_PROVIDER');
	await createOrg(prov2, 'Second Provider Co', 'SERVICE_PROVIDER');
}, 120000);

afterAll(async () => {
	await conn.dropDatabase();
	await conn.close();
	await app.close();
});

describe('first admin', () => {
	it('is created by the command, and only once unless forced', async () => {
		const model = users();
		await expect(createAdmin(model, 'bad', ADMIN_PASSWORD)).rejects.toThrow('not an email');
		await expect(createAdmin(model, 'boss@x.test', 'short')).rejects.toThrow('at least 10');
		await expect(createAdmin(model, 'admbuyer@x.test', ADMIN_PASSWORD)).rejects.toThrow('already used');
		await createAdmin(model, 'boss@x.test', ADMIN_PASSWORD);
		await expect(createAdmin(model, 'boss2@x.test', ADMIN_PASSWORD)).rejects.toThrow('An admin already exists');
		await createAdmin(model, 'boss2@x.test', ADMIN_PASSWORD, true);
		const stored = await conn.collection('users').findOne({ userEmail: 'boss@x.test' });
		expect(stored).toMatchObject({ userRole: 'ADMIN', userStatus: 'ACTIVE' });
		expect(stored.userPassword).not.toContain(ADMIN_PASSWORD);

		const login = await gql(ADMIN_LOGIN, { i: { userEmail: 'boss@x.test', password: ADMIN_PASSWORD } });
		expect(login.errors?.[0]?.message).toBeUndefined();
		admin = { token: login.data.adminLogin.token, id: login.data.adminLogin.user._id };
		expect(await error(ADMIN_LOGIN, { i: { userEmail: 'boss@x.test', password: 'wrong-password' } })).toContain('Invalid email or password');
		expect(await error(ADMIN_LOGIN, { i: { userEmail: 'admbuyer@x.test', password: PASSWORD } })).toContain('Admin access required');
	});
});

describe('admin calls are for admins only', () => {
	const ID = String(new mongoose.Types.ObjectId());
	const page = 'input:{page:1,limit:5}';
	const operations: Array<[string, string]> = [
		['getAllUsers', `query{getAllUsers(${page}){list{_id}}}`],
		['getUserById', `query{getUserById(userId:"${ID}"){_id}}`],
		['suspendUser', `mutation{suspendUser(userId:"${ID}"){_id}}`],
		['activateUser', `mutation{activateUser(userId:"${ID}"){_id}}`],
		['setUserAdmin', `mutation{setUserAdmin(userId:"${ID}",makeAdmin:true){_id}}`],
		['getAllOrganizations', `query{getAllOrganizations(${page}){list{_id}}}`],
		['suspendOrganization', `mutation{suspendOrganization(organizationId:"${ID}"){_id}}`],
		['activateOrganization', `mutation{activateOrganization(organizationId:"${ID}"){_id}}`],
		['setContentHidden', `mutation{setContentHidden(type:REVIEW,id:"${ID}",hidden:true){success}}`],
		['getAllReviews', `query{getAllReviews(${page}){list{_id}}}`],
		['getAllServiceRequests', `query{getAllServiceRequests(${page}){list{_id}}}`],
		['closeServiceRequest', `mutation{closeServiceRequest(requestId:"${ID}"){_id}}`],
		['getAllQuotes', `query{getAllQuotes(${page}){list{_id}}}`],
		['getQuoteById', `query{getQuoteById(quoteId:"${ID}"){_id}}`],
		['getAllOrders', `query{getAllOrders(${page}){list{_id}}}`],
		['changeOrderStatus', `mutation{changeOrderStatus(input:{orderId:"${ID}",orderStatus:CANCELLED}){_id}}`],
		['addOrderAdminNotes', `mutation{addOrderAdminNotes(input:{orderId:"${ID}",adminNotes:"x"}){_id}}`],
		['getAllArticles', `query{getAllArticles(${page}){list{_id}}}`],
		['createArticle', 'mutation{createArticle(input:{title:"t",slug:"t",body:"b",status:DRAFT}){_id}}'],
		['updateArticle', `mutation{updateArticle(input:{articleId:"${ID}"}){_id}}`],
		['deleteArticle', `mutation{deleteArticle(articleId:"${ID}"){success}}`],
		['publishArticle', `mutation{publishArticle(articleId:"${ID}"){_id}}`],
		['unpublishArticle', `mutation{unpublishArticle(articleId:"${ID}"){_id}}`],
		['getAuditLogs', `query{getAuditLogs(${page}){list{_id}}}`],
		['getDashboardStatistics', '{getDashboardStatistics{buyers}}'],
		['createCSFAQ', 'mutation{createCSFAQ(input:{question:"q",answer:"a",category:"c",order:1}){_id}}'],
		['updateCSFAQ', `mutation{updateCSFAQ(input:{faqId:"${ID}"}){_id}}`],
		['deleteCSFAQ', `mutation{deleteCSFAQ(faqId:"${ID}"){_id}}`],
		['getSupportRequests', 'query{getSupportRequests{list{_id}}}'],
		['setSupportRequestDone', `mutation{setSupportRequestDone(requestId:"${ID}",done:true){_id}}`],
	];

	it('covers every guarded admin operation', () => {
		const source = require('fs').readFileSync(require('path').join(__dirname, '../src/components/admin/admin.resolver.ts'), 'utf8') as string;
		const guarded = source.split('@UseGuards(AuthGuard, AdminGuard)').slice(1).map((part) => part.match(/public async (\w+)\(/)[1]);
		expect(operations.map((o) => o[0]).sort()).toEqual(guarded.sort());
	});

	it('refuses a logged-out visitor, a buyer, a provider and a demo visitor', async () => {
		await resetDemoData(conn, 'http://localhost:3001');
		const demo = await gql('mutation{demoLogin(role:"BUYER"){accessToken}}');
		expect(demo.errors?.[0]?.message).toBeUndefined();
		demoToken = demo.data.demoLogin.accessToken;
		for (const [name, query] of operations) {
			for (const [who, token] of [['logged out', undefined], ['buyer', buyer.token], ['provider', prov.token], ['demo', demoToken]] as const) {
				const res = await gql(query, {}, token);
				const message = res.errors?.[0]?.message ?? 'ALLOWED';
				expect(`${name} ${who}: ${message}`).toMatch(/Admin access required|Bearer Token|not authenticated|Authorization/i);
			}
		}
	}, 120000);
});

describe('suspending', () => {
	let jobId: string, quoteId: string, secondJobId: string;

	beforeAll(async () => {
		jobId = await newJob(buyer, 'Payroll for spring');
		quoteId = await newQuote(prov, jobId);
		secondJobId = await newJob(buyer, 'Second open job');
	});

	it('a suspended user cannot log in, use an old token, post, quote or chat', async () => {
		await ok(SEND, chat(quoteId, prov), prov.token);
		await ok(SUSPEND, { id: prov.id }, admin.token);
		expect(await error(LOGIN, { i: { userNick: prov.nick, userPassword: PASSWORD } })).toBe(SUSPENDED);
		expect(await error(CREATE_QUOTE, quoteInput(prov, secondJobId), prov.token)).toBe(SUSPENDED);
		expect(await error(SEND, chat(quoteId, prov), prov.token)).toBe(SUSPENDED);
		expect(await error(CHAT, { id: quoteId }, prov.token)).toBe(SUSPENDED);
		// The other side cannot write to them, and cannot accept their quote. History stays.
		expect(await error(SEND, chat(quoteId, buyer), buyer.token)).toBe(UNAVAILABLE);
		expect(await ok(CHAT, { id: quoteId }, buyer.token)).toMatchObject({ canSend: false, messages: [{ text: 'hello from admprov' }] });
		expect(await error(ACCEPT, { id: quoteId }, buyer.token)).toBe(UNAVAILABLE);

		await ok(SUSPEND, { id: buyer.id }, admin.token);
		expect(await error(CREATE_JOB, jobInput(buyer, 'While suspended'), buyer.token)).toBe(SUSPENDED);
		await ok(ACTIVATE, { id: buyer.id }, admin.token);
		await ok(ACTIVATE, { id: prov.id }, admin.token);
		expect((await gql(LOGIN, { i: { userNick: prov.nick, userPassword: PASSWORD } })).data?.login).toBeTruthy();
		await ok(SEND, chat(quoteId, buyer), buyer.token);
	});

	it('login errors carry a code, and suspension is told only after the right password', async () => {
		const code = async (query: string, input: object) => (await gql(query, { i: input })).errors?.[0].extensions.errorCode;
		const asAdmin = (userEmail: string, password: string) => code(ADMIN_LOGIN, { userEmail, password });
		expect(await asAdmin('admbuyer@x.test', 'Wrong1234')).toBe('BAD_LOGIN');
		expect(await asAdmin('admbuyer@x.test', PASSWORD)).toBe('ADMIN_REQUIRED');
		await ok(SUSPEND, { id: prov.id }, admin.token);
		expect(await code(LOGIN, { userNick: prov.nick, userPassword: 'Wrong1234' })).toBe('WRONG_PASSWORD');
		expect(await code(LOGIN, { userNick: prov.nick, userPassword: PASSWORD })).toBe('ACCOUNT_SUSPENDED');
		await ok(ACTIVATE, { id: prov.id }, admin.token);

		await conn.collection('users').updateOne({ userNick: 'admbuyer2' }, { $set: { userRole: 'ADMIN', userStatus: 'SUSPENDED' } });
		expect(await asAdmin('admbuyer2@x.test', 'Wrong1234')).toBe('BAD_LOGIN');
		expect(await asAdmin('admbuyer2@x.test', PASSWORD)).toBe('ACCOUNT_SUSPENDED');
		await conn.collection('users').updateOne({ userNick: 'admbuyer2' }, { $set: { userRole: 'BUYER', userStatus: 'ACTIVE' } });
		const bad = await gql('query{getAllUsers(input:{page:1,limit:1}){list{_id}}}', {}, 'not-a-token');
		expect(bad.errors?.[0].extensions.errorCode).toBe('TOKEN_INVALID');
	});

	it('a suspended user or company is not listed in the marketplace', async () => {
		const listed = async () => {
			const sorted = await gql('query($i:ProviderSortInput!){getProvidersSorted(input:$i){list{_id}}}', { i: { sortBy: 'rating', page: 1, limit: 100 } });
			const detail = await gql('query($id:String!){getProviderDetail(orgId:$id){_id}}', { id: prov.orgId });
			return [sorted.data.getProvidersSorted.list.some((o: any) => o._id === prov.orgId), !!detail.data?.getProviderDetail];
		};
		expect(await listed()).toEqual([true, true]);
		await ok(SUSPEND, { id: prov.id }, admin.token);
		expect(await listed()).toEqual([false, false]);
		await ok(ACTIVATE, { id: prov.id }, admin.token);
		await ok(SUSPEND_ORG, { id: prov.orgId }, admin.token);
		expect(await listed()).toEqual([false, false]);
		await ok(ACTIVATE_ORG, { id: prov.orgId }, admin.token);
		expect(await listed()).toEqual([true, true]);
	});

	it('a suspended provider company cannot log in or quote', async () => {
		await ok(SUSPEND_ORG, { id: prov.orgId }, admin.token);
		expect(await error(LOGIN, { i: { userNick: prov.nick, userPassword: PASSWORD } })).toBe(SUSPENDED);
		expect(await error(CREATE_QUOTE, quoteInput(prov, secondJobId), prov.token)).toBe(SUSPENDED);
		expect(await error(SEND, chat(quoteId, prov), prov.token)).toBe(SUSPENDED);
		expect(await error(SEND, chat(quoteId, buyer), buyer.token)).toBe(UNAVAILABLE);
		expect((await ok(ACTIVATE_ORG, { id: prov.orgId }, admin.token)).organizationStatus).toBe('ACTIVE');
		await ok(SEND, chat(quoteId, prov), prov.token);
	});

	it('a suspended buyer company cannot post, and its jobs get no quotes', async () => {
		expect(await openJobs(prov2)).toContain('Second open job');
		await ok(SUSPEND_ORG, { id: buyer.orgId }, admin.token);
		expect(await error(CREATE_JOB, jobInput(buyer, 'While suspended'), buyer.token)).toBe(SUSPENDED);
		expect(await openJobs(prov2)).not.toContain('Second open job');
		expect(await error(CREATE_QUOTE, quoteInput(prov2, secondJobId), prov2.token)).toBe('Service request not found.');
		await ok(ACTIVATE_ORG, { id: buyer.orgId }, admin.token);
		expect(await openJobs(prov2)).toContain('Second open job');
	});

	it('a token of a deleted account does not turn into another account', async () => {
		const gone = await signUp('admgone', 'BUYER');
		await conn.collection('users').deleteOne({ userNick: 'admgone' });
		await conn.collection('users').insertOne({ userNick: 'admgone', userRole: 'ADMIN', userStatus: 'ACTIVE', userEmail: 'other@x.test' });
		expect(await error('{getDashboardStatistics{buyers}}', {}, gone.token)).toBeTruthy();
		await conn.collection('users').deleteOne({ userNick: 'admgone' });
	});
});

describe('admin safety', () => {
	it('cannot suspend or demote themselves; promote and demote others', async () => {
		expect(await error(SUSPEND, { id: admin.id }, admin.token)).toBe('You cannot suspend your own account.');
		expect(await error(SET_ADMIN, { id: admin.id, m: false }, admin.token)).toBe('You cannot remove your own admin role.');
		expect((await ok(SET_ADMIN, { id: prov2.id, m: true }, admin.token)).userRole).toBe('ADMIN');
		expect(await error(SET_ADMIN, { id: prov2.id, m: true }, admin.token)).toBe('This user is already an admin.');
		// Back to what the company says.
		expect((await ok(SET_ADMIN, { id: prov2.id, m: false }, admin.token)).userRole).toBe('PROVIDER');
		expect(await error(SET_ADMIN, { id: prov2.id, m: false }, admin.token)).toBe('This user is not an admin.');
	});

	it('refuses a demo or suspended account as admin', async () => {
		const demoUser = await conn.collection('users').findOne({ demoSandboxId: null, isDemo: true });
		expect(demoUser).toBeTruthy();
		expect(await error(SET_ADMIN, { id: String(demoUser._id), m: true }, admin.token)).toBe('A demo or suspended account cannot be an admin.');
	});

	it('always leaves at least one active admin', async () => {
		const other = await conn.collection('users').findOne({ userEmail: 'boss2@x.test' });
		await ok(SET_ADMIN, { id: String(other._id), m: false }, admin.token);
		expect(await conn.collection('users').countDocuments({ userRole: 'ADMIN', userStatus: 'ACTIVE' })).toBe(1);
		// The last one can only act on themselves, which is refused.
		expect(await error(SUSPEND, { id: admin.id }, admin.token)).toContain('your own');
	});
});

describe('hide instead of delete', () => {
	let jobId: string, quoteId: string;

	beforeAll(async () => {
		jobId = await newJob(buyer2, 'Spam looking job');
		quoteId = await newQuote(prov, jobId);
	});

	it('a hidden quote disappears for the buyer and cannot be accepted', async () => {
		await ok(HIDE, { t: 'QUOTE', id: quoteId, h: true }, admin.token);
		expect(await ok(QUOTES_OF, { id: jobId }, buyer2.token)).toEqual([]);
		expect(await ok(PROVIDER_QUOTES, { id: jobId }, buyer2.token)).toEqual([]);
		expect((await ok(QUOTES_OF, { id: jobId }, prov.token))[0].isHidden).toBe(true);
		expect(await error(ACCEPT, { id: quoteId }, buyer2.token)).toBe('No data found!');
		expect(await error(SEND, chat(quoteId, buyer2), buyer2.token)).toBeTruthy();
		await ok(HIDE, { t: 'QUOTE', id: quoteId, h: false }, admin.token);
		expect(await ok(QUOTES_OF, { id: jobId }, buyer2.token)).toHaveLength(1);
	});

	it('a hidden request is gone for providers, still there for its owner and the admin', async () => {
		await ok(HIDE, { t: 'REQUEST', id: jobId, h: true }, admin.token);
		expect(await openJobs(prov2)).not.toContain('Spam looking job');
		expect(await openJobs(prov)).not.toContain('Spam looking job');
		expect(await error(CREATE_QUOTE, quoteInput(prov2, jobId), prov2.token)).toBe('Service request not found.');
		const mine = (await ok(JOBS, { i: { page: 1, limit: 100, search: {} } }, buyer2.token)).list;
		expect(mine.find((j: any) => j._id === jobId).isHidden).toBe(true);
		expect((await ok(REQUESTS, all({ reqTitle: 'spam' }), admin.token)).list).toMatchObject([{ _id: jobId, isHidden: true }]);
		// Nothing was deleted.
		expect(await conn.collection('serviceRequests').countDocuments({ reqTitle: 'Spam looking job' })).toBe(1);
		await ok(HIDE, { t: 'REQUEST', id: jobId, h: false }, admin.token);
		expect(await openJobs(prov2)).toContain('Spam looking job');
	});

	it('a hidden review leaves the profile and the stars, and comes back', async () => {
		const order = (await ok(ACCEPT, { id: quoteId }, buyer2.token)).order._id;
		for (const [step, who] of [['startOrder', prov], ['deliverOrder', prov], ['completeOrder', buyer2]] as const)
			await ok(`mutation{${step}(orderId:"${order}"){_id}}`, {}, who.token);
		await ok(RATE, { i: { orgId: prov.orgId, rating: 2, comment: 'rude words here' } }, buyer2.token);
		const before = (await ok(REVIEWS, { i: { page: 1, limit: 10, text: 'rude' } }, admin.token)).list;
		expect(before).toMatchObject([{ organizationName: 'Adm Provider Co', authorNick: 'admbuyer2' }]);
		const id = before[0]._id;

		await ok(HIDE, { t: 'REVIEW', id, h: true }, admin.token);
		await ok(HIDE, { t: 'REVIEW', id, h: true }, admin.token); // twice must not count twice
		expect(await ok(PROFILE, { id: prov.orgId }, buyer2.token)).toMatchObject({ reviewsCount: 0, orgReviews: [] });
		expect(await error(RATE, { i: { orgId: prov.orgId, rating: 5, comment: 'again' } }, buyer2.token)).toContain('hidden by an admin');

		await ok(HIDE, { t: 'REVIEW', id, h: false }, admin.token);
		expect(await ok(PROFILE, { id: prov.orgId }, buyer2.token)).toMatchObject({ reviewsCount: 1, orgAverageRating: 2, orgReviews: [{ comment: 'rude words here' }] });
	});
});

describe('lists, search and filters', () => {
	const nicks = async (search: any) => (await ok(USERS, all(search), admin.token)).list.map((u: any) => u.userNick).sort();

	it('users: by nick, email or company, role and status', async () => {
		expect(await nicks({ text: 'admprov2' })).toEqual(['admprov2']);
		expect(await nicks({ text: 'boss@x' })).toEqual(['boss']);
		expect((await ok(USERS, all({ text: 'second provider' }), admin.token)).list).toMatchObject([{ userNick: 'admprov2', organizationName: 'Second Provider Co' }]);
		expect(await nicks({ userRole: 'PROVIDER', text: 'adm' })).toEqual(['admprov', 'admprov2']);
		expect(await nicks({ userRole: 'ADMIN' })).toEqual(['boss']);
		expect(await nicks({ text: '.*(' })).toEqual([]);
		await ok(SUSPEND, { id: buyer2.id }, admin.token);
		expect(await nicks({ userStatus: 'SUSPENDED' })).toEqual(['admbuyer2']);
		await ok(ACTIVATE, { id: buyer2.id }, admin.token);
	});

	it('requests, quotes and orders: filters, dates and names; counts match the lists', async () => {
		const orders = await ok(ORDERS, all({ text: 'second buyer' }), admin.token);
		expect(orders.list).toMatchObject([{ orderBuyerOrgData: { organizationName: 'Second Buyer Co' }, orderProviderOrgData: { organizationName: 'Adm Provider Co' } }]);
		expect(orders.metaCounter[0].total).toBe(orders.list.length);
		expect((await ok(ORDERS, all({ text: orders.list[0]._id }), admin.token)).list).toHaveLength(1);
		expect((await ok(ORDERS, all({ text: 'spam looking' }), admin.token)).list).toHaveLength(1);
		// The shared demo companies have finished orders too; they carry the Demo mark.
		const done = (await ok(ORDERS, all({ orderStatus: 'COMPLETED' }), admin.token)).list;
		expect(done.every((o: any) => o.orderStatus === 'COMPLETED')).toBe(true);
		expect(done.map((o: any) => o._id)).toContain(orders.list[0]._id);
		expect((await ok(ORDERS, all({ orderStatus: 'CANCELLED' }), admin.token)).list).toHaveLength(0);

		const byName = await ok(QUOTES, all({ text: 'adm provider' }), admin.token);
		expect(byName.list.length).toBeGreaterThan(0);
		expect(byName.list.every((q: any) => q.quoteProviderOrgData.organizationName === 'Adm Provider Co')).toBe(true);
		expect((await ok(QUOTES, all({ text: 'payroll' }), admin.token)).list).toHaveLength(1);

		for (const query of [REQUESTS, QUOTES, ORDERS]) {
			const today = await ok(query, all({ createdAtFrom: inDays(-1), createdAtTo: inDays(1) }), admin.token);
			expect(today.metaCounter[0].total).toBeGreaterThan(0);
			expect((await ok(query, all({ createdAtTo: inDays(-2) }), admin.token)).list.filter((r: any) => !r.isDemo)).toEqual([]);
		}
	});

	it('companies show real counts', async () => {
		const list = (await ok(ORGS, all({ organizationName: 'Adm ' }), admin.token)).list;
		expect(list.find((o: any) => o.organizationName === 'Adm Buyer Co')).toMatchObject({ requestCount: 2 });
		expect(list.find((o: any) => o.organizationName === 'Adm Provider Co')).toMatchObject({ quoteCount: 2, orderCount: 1 });
	});

	it('dashboard counts real records only', async () => {
		const stats = await ok(STATS, {}, admin.token);
		const real = { isDemo: { $ne: true } };
		expect(stats).toMatchObject({
			buyers: await conn.collection('users').countDocuments({ ...real, userRole: 'BUYER' }),
			providers: await conn.collection('users').countDocuments({ ...real, userRole: 'PROVIDER' }),
			requestsTotal: await conn.collection('serviceRequests').countDocuments(real),
			ordersTotal: 1,
			ordersWeek: 1,
			activeDemos: 1,
		});
		// admbuyer, admbuyer2 and the demoted second admin: none of the demo buyers.
		expect(stats.buyers).toBe(3);
		expect(stats.recentOrders).toMatchObject([{ orderBuyerOrgData: { organizationName: 'Second Buyer Co' } }]);
		// Demo rows in the lists are marked.
		expect((await ok(USERS, all({ text: 'demo' }), admin.token)).list.some((u: any) => u.isDemo)).toBe(true);
	});
});

describe('orders', () => {
	it('an admin cancel closes the request and quote; finished orders are final', async () => {
		const jobId = await newJob(buyer2, 'Order to cancel');
		const quoteId = await newQuote(prov2, jobId);
		const orderId = (await ok(ACCEPT, { id: quoteId }, buyer2.token)).order._id;
		expect(await error(ORDER_STATUS, { i: { orderId, orderStatus: 'DISPUTE' } }, admin.token)).toBe('This order status cannot be set.');
		expect((await ok(ORDER_STATUS, { i: { orderId, orderStatus: 'IN_PROGRESS' } }, admin.token)).orderStatus).toBe('IN_PROGRESS');
		expect((await ok(ORDERS, all({ orderStatus: 'IN_PROGRESS' }), admin.token)).list).toHaveLength(1);
		await ok(ORDER_STATUS, { i: { orderId, orderStatus: 'CANCELLED' } }, admin.token);
		expect((await conn.collection('serviceRequests').findOne({ reqTitle: 'Order to cancel' })).reqStatus).toBe('CANCELLED');
		expect((await conn.collection('quotes').findOne({ _id: new mongoose.Types.ObjectId(quoteId) })).quoteStatus).toBe('CANCELLED');
		expect(await error(ORDER_STATUS, { i: { orderId, orderStatus: 'NEW' } }, admin.token)).toBe('A completed or cancelled order cannot be changed.');
		await ok('mutation($i:AddOrderAdminNotesInput!){addOrderAdminNotes(input:$i){_id}}', { i: { orderId, adminNotes: 'refund agreed' } }, admin.token);
	});

	it('an admin can close a request', async () => {
		const jobId = await newJob(buyer2, 'To be closed');
		expect((await ok('mutation($id:String!){closeServiceRequest(requestId:$id){reqStatus}}', { id: jobId }, admin.token)).reqStatus).toBe('CLOSED');
	});
});

describe('articles, FAQs, messages and the log', () => {
	it('articles: create, edit, publish, unpublish, delete', async () => {
		const FIELDS = '{_id title slug status}';
		const made = await ok(`mutation($i:CreateArticleInput!){createArticle(input:$i)${FIELDS}}`, { i: { title: 'Admin guide', slug: 'admin-guide', body: '<p>Hi</p>', status: 'DRAFT' } }, admin.token);
		const published = 'query{getPublishedArticles(input:{page:1,limit:50}){list{title}}}';
		const titles = async () => (await gql(published)).data.getPublishedArticles.list.map((a: any) => a.title);
		expect(await titles()).not.toContain('Admin guide');
		await ok(`mutation($i:UpdateArticleInput!){updateArticle(input:$i)${FIELDS}}`, { i: { articleId: made._id, title: 'Admin guide 2' } }, admin.token);
		await ok(`mutation($id:String!){publishArticle(articleId:$id)${FIELDS}}`, { id: made._id }, admin.token);
		expect(await titles()).toContain('Admin guide 2');
		await ok(`mutation($id:String!){unpublishArticle(articleId:$id)${FIELDS}}`, { id: made._id }, admin.token);
		expect(await titles()).not.toContain('Admin guide 2');
		await ok('mutation($id:String!){deleteArticle(articleId:$id){success}}', { id: made._id }, admin.token);
		expect(await conn.collection('articles').countDocuments({ title: 'Admin guide 2' })).toBe(0);
	});

	it('article HTML is cleaned on the server', async () => {
		const dirty = '<h2>T</h2><p onclick="x()">ok <a href="javascript:alert(1)">bad</a> <a href="https://x.test" target="_blank">good</a></p><script>alert(1)</script><img src="https://x.test/a.png" onerror="alert(1)"><iframe src="https://x.test"></iframe>';
		const made = await ok('mutation($i:CreateArticleInput!){createArticle(input:$i){_id body}}', { i: { title: 'Dirty', slug: 'dirty', body: dirty, status: 'DRAFT' } }, admin.token);
		for (const bad of ['onclick', 'onerror', 'script', 'iframe', 'javascript:']) expect(made.body).not.toContain(bad);
		expect(made.body).toContain('<h2>T</h2>');
		expect(made.body).toContain('rel="noopener noreferrer"');
		expect(made.body).toContain('<img src="https://x.test/a.png"');
		const changed = await ok('mutation($i:UpdateArticleInput!){updateArticle(input:$i){body}}', { i: { articleId: made._id, body: '<p>x</p><script>y()</script>' } }, admin.token);
		expect(changed.body).toBe('<p>x</p>');
	});

	it('FAQs and contact messages', async () => {
		const faq = await ok('mutation($i:CreateCSFAQInput!){createCSFAQ(input:$i){_id}}', { i: { question: 'How?', answer: 'So.', category: 'General', order: 1 } }, admin.token);
		await ok('mutation($i:UpdateCSFAQInput!){updateCSFAQ(input:$i){_id}}', { i: { faqId: faq._id, answer: 'Like so.' } }, admin.token);
		await ok('mutation($id:String!){deleteCSFAQ(faqId:$id){_id}}', { id: faq._id }, admin.token);

		const sent = await gql('mutation($i:CreateSupportRequestInput!){createSupportRequest(input:$i){_id status}}', { i: { name: 'Kim', email: 'kim@x.test', topic: 'Account', message: 'Please help me with a bill.' } });
		expect(sent.errors?.[0]?.message).toBeUndefined();
		const id = sent.data.createSupportRequest._id;
		const open = async () => (await ok(STATS, {}, admin.token)).openMessages;
		expect(await open()).toBe(1);
		const DONE = 'mutation($id:String!,$d:Boolean!){setSupportRequestDone(requestId:$id,done:$d){status}}';
		expect((await ok(DONE, { id, d: true }, admin.token)).status).toBe('DONE');
		expect(await open()).toBe(0);
		expect((await ok(DONE, { id, d: false }, admin.token)).status).toBe('NEW');
	});

	it('every admin change is in the log, with who did it', async () => {
		const log = await ok('query{getAuditLogs(input:{page:1,limit:100}){list{action targetName adminUser{userNick}}}}', {}, admin.token);
		const actions = new Set(log.list.map((l: any) => l.action));
		for (const action of ['USER_SUSPENDED', 'USER_ACTIVATED', 'USER_MADE_ADMIN', 'USER_ADMIN_REMOVED', 'ORG_SUSPENDED', 'ORG_ACTIVATED', 'CONTENT_HIDDEN', 'CONTENT_UNHIDDEN', 'ORDER_STATUS_CHANGED', 'ORDER_NOTES_ADDED', 'REQUEST_CLOSED', 'ARTICLE_CREATED', 'ARTICLE_UPDATED', 'ARTICLE_PUBLISHED', 'ARTICLE_UNPUBLISHED', 'ARTICLE_DELETED', 'FAQ_CREATED', 'FAQ_UPDATED', 'FAQ_DELETED', 'SUPPORT_DONE', 'SUPPORT_REOPENED'])
			expect([...actions]).toContain(action);
		expect(log.list.every((l: any) => l.adminUser?.userNick === 'boss')).toBe(true);
	});
});
