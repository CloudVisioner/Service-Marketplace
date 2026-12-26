/**
 * npm run seed:dev  ->  fills the LOCAL dev database with FAKE data.
 *
 * Safe to run twice: every record is found by a unique key and only created if missing (nothing is overwritten).
 * Refuses to run when NODE_ENV=production or when the Mongo host ends with mongodb.net (Atlas).
 * Never prints the connection string, only the database name.
 *
 * Logins (all fake): password is DEV_PASSWORD below.
 *   admin:   admin@seed.test   (admin login uses the email)
 *   buyers:  buyer1, buyer2    (login uses the nick)
 *   providers: prov1 .. prov5
 */
import mongoose from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { getMongoConfig } from '../apps/nestar-api/src/database/mongo-config';
import UserSchema from '../apps/nestar-api/src/schemas/User.model';
import OrganizationSchema from '../apps/nestar-api/src/schemas/Organization.model';
import ServiceRequestSchema from '../apps/nestar-api/src/schemas/ServiceRequest.model';
import QuoteSchema from '../apps/nestar-api/src/schemas/Quote.model';
import OrderSchema from '../apps/nestar-api/src/schemas/Order.model';

const DEV_PASSWORD = 'Dev12345';
const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);

function refuseUnsafe(): string {
	if (process.env.NODE_ENV === 'production') {
		throw new Error('[seed] Refusing to run: NODE_ENV is production.');
	}
	const config = getMongoConfig(); // also refuses mongodb.net, and a missing MONGO_DEV
	if (config.hosts.some((h) => h.endsWith('mongodb.net'))) {
		throw new Error('[seed] Refusing to run: the database host ends with mongodb.net.');
	}
	return config.uri;
}

async function main() {
	const uri = refuseUnsafe();
	const { dbName } = getMongoConfig();
	await mongoose.connect(uri);
	console.log(`[seed] Connected to database "${dbName}"`);

	const User = mongoose.model('User', UserSchema);
	const Organization = mongoose.model('Organization', OrganizationSchema);
	const ServiceRequest = mongoose.model('ServiceRequest', ServiceRequestSchema);
	const Quote = mongoose.model('Quote', QuoteSchema);
	const Order = mongoose.model('Order', OrderSchema);

	const hash = await bcrypt.hash(DEV_PASSWORD, await bcrypt.genSalt());
	const created = { users: 0, orgs: 0, requests: 0, quotes: 0, orders: 0 };

	/** Create a record only if the filter finds nothing. Returns the record id either way. */
	async function ensure(model: mongoose.Model<any>, filter: object, data: object, counter: keyof typeof created) {
		const res: any = await model.findOneAndUpdate(filter, { $setOnInsert: data }, { upsert: true, new: true, includeResultMetadata: true });
		if (!res.lastErrorObject?.updatedExisting) created[counter]++;
		return res.value._id as mongoose.Types.ObjectId;
	}

	async function makeAccount(nick: string, email: string, role: string, orgName: string | null, orgType: string | null, extra: any = {}) {
		const userId = await ensure(
			User,
			{ userNick: nick },
			{
				userNick: nick,
				userEmail: email,
				userPassword: hash,
				userRole: role,
				userStatus: 'ACTIVE',
				userAuthType: 'EMAIL',
				userTotalServiceRequests: 0,
				userTotalQuotes: 0,
				userOrgCount: orgName ? 1 : 0,
			},
			'users',
		);
		if (!orgName) return { userId, orgId: null as any };
		const orgId = await ensure(
			Organization,
			{ organizationName: orgName },
			{
				organizationName: orgName,
				orgType,
				orgStatus: 'ACTIVE',
				orgOwnerUserId: userId,
				orgCountry: 'South Korea',
				orgCity: extra.city || 'Seoul',
				organizationDescription: `${orgName} is a small team that cares about clear communication and on-time delivery.`,
				orgVerified: true,
				...(extra.org || {}),
			},
			'orgs',
		);
		await User.updateOne({ _id: userId, userOrganizationId: { $exists: false } }, { $set: { userOrganizationId: orgId } });
		return { userId, orgId };
	}

	// ---- 1 admin, 2 buyers, 5 providers ----
	await makeAccount('admin_dev', 'admin@seed.test', 'ADMIN', null, null);
	const buyers = [
		await makeAccount('buyer1', 'buyer1@seed.test', 'BUYER', 'Northgate Bakery & Cafe', 'BUYER', { city: 'Seoul' }),
		await makeAccount('buyer2', 'buyer2@seed.test', 'BUYER', 'Linden Trade Supplies', 'BUYER', { city: 'Busan' }),
	];
	const providerDefs = [
		['prov1', 'Alder Web Studio', 'IT_AND_SOFTWARE', 'WEB_APP_DEVELOPMENT', 'Seoul'],
		['prov2', 'Fieldnote Data Labs', 'IT_AND_SOFTWARE', 'DATA_AND_AI', 'Busan'],
		['prov3', 'Copperline Brand Agency', 'DESIGN_AND_CREATIVE', 'VISUAL_IDENTITY_AND_BRANDING', 'Seoul'],
		['prov4', 'Brightside Growth Marketing', 'MARKETING_AND_SALES', 'DIGITAL_MARKETING', 'Incheon'],
		['prov5', 'Fairmont Legal Advisors', 'BUSINESS_SERVICES', 'FINANCIAL_AND_LEGAL', 'Daegu'],
	];
	const providers: Array<{ userId: any; orgId: any }> = [];
	for (const [nick, name, cat, sub, city] of providerDefs) {
		providers.push(
			await makeAccount(nick, `${nick}@seed.test`, 'PROVIDER', name, 'SERVICE_PROVIDER', {
				city,
				org: { categoryId: [cat], subCategory: [sub], orgSkills: [sub.toLowerCase().replace(/_/g, ' ')] },
			}),
		);
	}

	// ---- jobs in every status ----
	const jobDefs: Array<[number, string, string, string, string, string, number]> = [
		// [buyer index, title, status, category, sub, budget, deadline days]
		[0, 'Website for a neighbourhood bakery', 'OPEN', 'IT_AND_SOFTWARE', 'WEB_APP_DEVELOPMENT', '$3,000 - $5,000', 30],
		[0, 'Sales dashboard for our online shop', 'OPEN', 'IT_AND_SOFTWARE', 'DATA_AND_AI', '$5,000 - $10,000', 45],
		[1, 'New logo and brand guide for our shop', 'OPEN', 'DESIGN_AND_CREATIVE', 'VISUAL_IDENTITY_AND_BRANDING', '$1,000 - $2,000', 20],
		[0, 'Marketing plan for the spring season', 'DRAFT', 'MARKETING_AND_SALES', 'DIGITAL_MARKETING', '$2,000 - $3,000', 40],
		[1, 'Review of a supplier contract', 'ACTIVE', 'BUSINESS_SERVICES', 'FINANCIAL_AND_LEGAL', '$1,000 - $2,000', 15],
		[1, 'Mobile landing page for a product launch', 'COMPLETED', 'IT_AND_SOFTWARE', 'WEB_APP_DEVELOPMENT', '$2,000 - $3,000', -5],
		[0, 'Instagram campaign for the bakery', 'CLOSED', 'MARKETING_AND_SALES', 'DIGITAL_MARKETING', '$1,000 - $2,000', -20],
		[1, 'Translation of our price list into German', 'CANCELLED', 'BUSINESS_SERVICES', 'ADMIN_AND_VIRTUAL_SUPPORT', '$500 - $1,000', 10],
		[0, 'Intro video for cafe launch', 'ACTIVE', 'DESIGN_AND_CREATIVE', 'MOTION_AND_VIDEO', '$1,000 - $2,000', 25],
		[1, 'Clean up our customer spreadsheet', 'ACTIVE', 'IT_AND_SOFTWARE', 'DATA_AND_AI', '$1,000 - $2,000', 12],
	];
	const jobs: Record<string, any> = {};
	for (const [b, title, status, cat, sub, budget, days] of jobDefs) {
		const buyer = buyers[b];
		jobs[title] = await ensure(
			ServiceRequest,
			{ reqTitle: title },
			{
				reqTitle: title,
				reqDescription: `${title}. Looking for a reliable provider with a clear quote and a realistic timeline.`,
				reqBuyerOrgId: buyer.orgId,
				reqCreatedByUserId: buyer.userId,
				reqStatus: status,
				reqCategory: cat,
				reqSubCategory: sub,
				reqBudgetRange: budget,
				reqDeadline: inDays(days),
				reqUrgency: 'NORMAL',
				reqSkillsNeeded: [sub.toLowerCase().replace(/_/g, ' ')],
				reqAttachments: [],
				reqTotalLikes: 0,
				reqTotalViews: 0,
				reqTotalQuotes: 0,
				reqNewQuotesCount: 0,
				isFlagged: false,
			},
			'requests',
		);
	}

	// ---- quotes (providers index: 0 web, 1 data, 2 brand, 3 marketing, 4 legal) ----
	async function quote(jobTitle: string, p: number, status: string, amount: number, validDays: number, msg: string) {
		const prov = providers[p];
		const reqId = jobs[jobTitle];
		const id = await ensure(
			Quote,
			{ quoteServiceReqId: reqId, quoteProviderOrgId: prov.orgId },
			{
				quoteServiceReqId: reqId,
				quoteProviderOrgId: prov.orgId,
				quoteCreatedByUserId: prov.userId,
				quoteMessage: msg,
				quoteStatus: status,
				quoteAmount: amount,
				quoteValidUntil: inDays(validDays),
				quoteTotalLikes: 0,
				isFlagged: false,
			},
			'quotes',
		);
		return { id, prov, amount, reqId };
	}
	await quote('Website for a neighbourhood bakery', 0, 'PENDING', 4200, 14, 'We build it in 4 weeks.');
	await quote('Website for a neighbourhood bakery', 1, 'PENDING', 3800, 10, 'Fast and simple site.');
	await quote('Sales dashboard for our online shop', 1, 'PENDING', 7500, 21, 'Dashboard with a forecast model.');
	await quote('Sales dashboard for our online shop', 0, 'EXPIRED', 8200, -3, 'Offer ended already.');
	await quote('New logo and brand guide for our shop', 2, 'PENDING', 1500, 7, 'Three logo ideas, one guide.');
	await quote('New logo and brand guide for our shop', 3, 'CANCELLED', 1200, 7, 'Cancelled by us.');
	const accepted = await quote('Review of a supplier contract', 4, 'ACCEPTED', 1400, 30, 'Review in 5 days.');
	await quote('Review of a supplier contract', 2, 'REJECTED', 1100, 30, 'Not chosen.');
	const doneQuote = await quote('Mobile landing page for a product launch', 0, 'ACCEPTED', 2500, -5, 'Landing page in 2 weeks.');
	const closedQuote = await quote('Instagram campaign for the bakery', 3, 'ACCEPTED', 1800, -20, 'Four weeks of posts.');
	const startedQuote = await quote('Intro video for cafe launch', 2, 'ACCEPTED', 1600, 30, 'Thirty second intro video.');
	const deliveredQuote = await quote('Clean up our customer spreadsheet', 1, 'ACCEPTED', 1300, 30, 'Clean and de-duplicate the data.');

	// ---- orders for the accepted quotes ----
	async function order(q: any, buyerIdx: number, status: string) {
		await ensure(
			Order,
			{ orderQuoteId: q.id },
			{
				orderBuyerOrgId: buyers[buyerIdx].orgId,
				orderProviderOrgId: q.prov.orgId,
				orderServiceReqId: q.reqId,
				orderQuoteId: q.id,
				orderCreatedByUserId: buyers[buyerIdx].userId,
				orderStatus: status,
				orderAmount: q.amount,
			},
			'orders',
		);
	}
	await order(accepted, 1, 'NEW');
	await order(doneQuote, 1, 'COMPLETED');
	await order(closedQuote, 0, 'COMPLETED');
	await order(startedQuote, 0, 'IN_PROGRESS');
	await order(deliveredQuote, 1, 'DELIVERED');

	// ---- keep the counters of the jobs in step with the quotes ----
	for (const reqId of Object.values(jobs)) {
		const total = await Quote.countDocuments({ quoteServiceReqId: reqId });
		await ServiceRequest.updateOne({ _id: reqId }, { $set: { reqTotalQuotes: total } });
	}

	console.log(
		`[seed] Done. New this run: ${created.users} users, ${created.orgs} organizations, ${created.requests} jobs, ` +
			`${created.quotes} quotes, ${created.orders} orders. (0 everywhere = it was already seeded.)`,
	);
	console.log(`[seed] Logins: buyer1, buyer2, prov1..prov5 (by nick), admin@seed.test (admin login). Password: ${DEV_PASSWORD}`);
	await mongoose.disconnect();
}

main().catch(async (err) => {
	console.error(String(err?.message || err));
	await mongoose.disconnect().catch(() => undefined);
	process.exit(1);
});
