/**
 * The demo marketplace. All of it is invented.
 *
 * Shared (resetDemoData): 12 providers (plus 12 without history, market-data.ts) and 4 buyer companies with past jobs and reviews. Visitors only read them.
 * One sandbox (buildSandbox): a new buyer or provider account for one visitor, with requests, quotes and orders
 * in every status, and the shared companies as the other side.
 */
import { createHash, randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import type { Connection, Model, Schema } from 'mongoose';
import { Types } from 'mongoose';
import { MARKET_PROVIDERS } from './market-data';
import UserSchema from '../schemas/User.model';
import OrganizationSchema from '../schemas/Organization.model';
import ServiceRequestSchema from '../schemas/ServiceRequest.model';
import QuoteSchema from '../schemas/Quote.model';
import OrderSchema from '../schemas/Order.model';
import RatingSchema from '../schemas/Rating.model';
import NotificationSchema from '../schemas/Notification.model';
import ChatMessageSchema from '../schemas/ChatMessage.model';

/** The website the demo pictures are served from (frontend/public/demo). */
export function siteUrl(): string {
	return (process.env.FRONTEND_URL || 'http://localhost:3001').split(',')[0].trim().replace(/\/+$/, '');
}

const DAY = 86400000;
const days = (n: number) => new Date(Date.now() + n * DAY);
/** The same key gives the same id on every run, so links keep working after a reset. */
const oid = (key: string) => new Types.ObjectId(createHash('sha1').update(`demo:${key}`).digest('hex').slice(0, 24));

type Cat = 'IT_AND_SOFTWARE' | 'BUSINESS_SERVICES' | 'MARKETING_AND_SALES' | 'DESIGN_AND_CREATIVE';

interface Provider {
	key: string; name: string; cat: Cat; subs: string[]; city: string; country: string; rate: number; min: number;
	team: number; since: number; skills: string[]; bio: string;
	services: Array<[string, number, string]>;
	work: Array<[string, number]>;
}

const PROVIDERS: Provider[] = [
	{ key: 'dalbit', name: 'Dalbit Digital Studio', cat: 'IT_AND_SOFTWARE', subs: ['WEB_APP_DEVELOPMENT', 'DATA_AND_AI'], city: 'Seoul', country: 'South Korea', rate: 70, min: 1500, team: 8, since: 2019,
		skills: ['React', 'Next.js', 'Node.js', 'MongoDB', 'Payments'],
		bio: 'We are a small team in Seoul that builds websites and web apps for shops, clinics and local services. We start with a short plan you can read, show progress every week, and hand over the code and the accounts to you.',
		services: [['Business website', 1800, 'project'], ['Online ordering or booking', 3500, 'project'], ['Monthly care and updates', 250, 'month']],
		work: [['Page plan for a booking site', 196645], ['Gallery site for a photo studio', 1029757], ['Order system back office', 546819]] },
	{ key: 'seorak', name: 'Seorak Cloud Partners', cat: 'IT_AND_SOFTWARE', subs: ['INFRASTRUCTURE_AND_CLOUD', 'SOFTWARE_TESTING_AND_QA'], city: 'Incheon', country: 'South Korea', rate: 95, min: 2000, team: 12, since: 2017,
		skills: ['AWS', 'Docker', 'CI/CD', 'Monitoring', 'Load testing'],
		bio: 'We move small companies to the cloud and keep them running. Backups, alerts and a written recovery plan come with every setup.',
		services: [['Cloud move', 4000, 'project'], ['Backup and monitoring setup', 1200, 'project'], ['On-call support', 600, 'month']],
		work: [['Storage upgrade for a clinic', 1148820], ['Server room plan', 4508751], ['Office network cleanup', 442150]] },
	{ key: 'bluefinch', name: 'Bluefinch Data Works', cat: 'IT_AND_SOFTWARE', subs: ['DATA_AND_AI'], city: 'Austin', country: 'United States', rate: 130, min: 3000, team: 6, since: 2020,
		skills: ['Python', 'SQL', 'Dashboards', 'Forecasting', 'LLM'],
		bio: 'We turn sales and stock spreadsheets into dashboards a team reads every morning, and add simple forecasts where they help.',
		services: [['Sales dashboard', 3200, 'project'], ['Data cleanup', 900, 'project'], ['AI assistant for documents', 5000, 'project']],
		work: [['Retail sales dashboard', 265087], ['Analytics workspace', 577585], ['Data pipeline logs', 207580]] },
	{ key: 'mugunghwa', name: 'Mugunghwa Tax & Accounting', cat: 'BUSINESS_SERVICES', subs: ['FINANCIAL_AND_LEGAL'], city: 'Seoul', country: 'South Korea', rate: 80, min: 500, team: 9, since: 2014,
		skills: ['Bookkeeping', 'VAT', 'Payroll', 'Contracts'],
		bio: 'Bookkeeping, VAT filing and payroll for small companies, explained in Korean and English. You always know what is due and when.',
		services: [['Monthly bookkeeping', 300, 'month'], ['VAT filing', 450, 'filing'], ['Company setup', 1200, 'project']],
		work: [['Yearly report for a retailer', 95916], ['Cash flow review', 590022], ['Budget plan workshop', 669615]] },
	{ key: 'haeundae', name: 'Haeundae People Ops', cat: 'BUSINESS_SERVICES', subs: ['HR_AND_OPERATIONS'], city: 'Busan', country: 'South Korea', rate: 65, min: 600, team: 5, since: 2021,
		skills: ['Recruiting', 'Onboarding', 'HR policy', 'Process design'],
		bio: 'Hiring and HR for teams without an HR department. We write the job post, run the first interviews and prepare a clear first week.',
		services: [['Hiring one role', 1500, 'hire'], ['Employee handbook', 900, 'project'], ['HR support', 400, 'month']],
		work: [['Hiring sprint for a cafe group', 7688336], ['Onboarding notebook', 196644], ['Team process workshop', 1181467]] },
	{ key: 'whitlock', name: 'Whitlock Advisory', cat: 'BUSINESS_SERVICES', subs: ['STRATEGY_AND_CONSULTING'], city: 'Chicago', country: 'United States', rate: 210, min: 2500, team: 4, since: 2016,
		skills: ['Planning', 'Pricing', 'Market research'],
		bio: 'Plain-language growth plans for owners who need to decide what to do next quarter, with numbers to back each choice.',
		services: [['Pricing review', 2500, 'project'], ['Market entry study', 6000, 'project'], ['Advisory call', 210, 'hour']],
		work: [['Pricing study', 590016], ['Market tracker', 534216], ['Investor numbers', 210607]] },
	{ key: 'namsan', name: 'Namsan Growth House', cat: 'MARKETING_AND_SALES', subs: ['DIGITAL_MARKETING', 'SALES_AND_LEAD_GEN'], city: 'Seoul', country: 'South Korea', rate: 75, min: 800, team: 10, since: 2018,
		skills: ['Google Ads', 'Naver Ads', 'Analytics', 'SEO'],
		bio: 'Search and social campaigns for Korean and international brands. One clear report each month: what we spent, what came back, what changes.',
		services: [['Ad campaign setup', 900, 'project'], ['Ad management', 700, 'month'], ['SEO audit', 650, 'project']],
		work: [['Product launch campaign', 1779487], ['Monthly report screen', 6476587], ['Season sale campaign', 5632399]] },
	{ key: 'thistle', name: 'Thistle Social Co', cat: 'MARKETING_AND_SALES', subs: ['SOCIAL_MEDIA_MANAGEMENT'], city: 'Glasgow', country: 'United Kingdom', rate: 55, min: 400, team: 4, since: 2020,
		skills: ['Instagram', 'TikTok', 'Community', 'Content calendar'],
		bio: 'We run social accounts for cafes, shops and studios: a monthly calendar, real photos and fast, friendly replies.',
		services: [['Social media management', 600, 'month'], ['Content calendar', 250, 'month'], ['Short video pack', 500, 'project']],
		work: [['Cafe content series', 1181244], ['Community campaign', 1485548], ['Music brand posts', 1037992]] },
	{ key: 'rheinwerk', name: 'Rheinwerk Content', cat: 'MARKETING_AND_SALES', subs: ['CONTENT_AND_COPYWRITING'], city: 'Cologne', country: 'Germany', rate: 85, min: 300, team: 3, since: 2015,
		skills: ['Copywriting', 'Translation', 'SEO writing', 'Newsletters'],
		bio: 'Website text, product pages and newsletters in English and German, written to sound like your company.',
		services: [['Website copy', 1100, 'project'], ['Newsletter', 220, 'issue'], ['Translation', 120, '1000 words']],
		work: [['Brand story for a bookshop', 1907784], ['Developer guide', 1181671], ['Launch page text', 257897]] },
	{ key: 'jeju', name: 'Jeju Tide Design', cat: 'DESIGN_AND_CREATIVE', subs: ['VISUAL_IDENTITY_AND_BRANDING', 'UI_UX_AND_WEB_DESIGN'], city: 'Jeju', country: 'South Korea', rate: 85, min: 700, team: 5, since: 2019,
		skills: ['Logo', 'Brand guide', 'Figma', 'Packaging'],
		bio: 'Identities and interface design for food, travel and lifestyle brands. Three directions first, then one finished system you can use yourself.',
		services: [['Logo and brand guide', 1600, 'project'], ['App or web design', 2800, 'project'], ['Packaging design', 900, 'product']],
		work: [['Colorful identity mural', 1194420], ['Design studio screens', 225502], ['Sound brand concept', 1037992]] },
	{ key: 'marigold', name: 'Marigold Motion Works', cat: 'DESIGN_AND_CREATIVE', subs: ['MOTION_AND_VIDEO'], city: 'Portland', country: 'United States', rate: 110, min: 1000, team: 6, since: 2018,
		skills: ['After Effects', 'Editing', 'Filming', 'Storyboards'],
		bio: 'Short product videos and animated explainers. You approve the storyboard before we film or animate anything.',
		services: [['30 second product video', 1500, 'video'], ['Animated explainer', 2600, 'video'], ['Editing', 110, 'hour']],
		work: [['Product shoot', 66134], ['Game gear spot', 3945683], ['Autumn brand film', 1591447]] },
	{ key: 'komorebi', name: 'Komorebi Print Studio', cat: 'DESIGN_AND_CREATIVE', subs: ['ILLUSTRATION_AND_PRINT'], city: 'Kyoto', country: 'Japan', rate: 60, min: 250, team: 3, since: 2013,
		skills: ['Illustration', 'Menus', 'Catalogs', 'Print'],
		bio: 'Illustrated menus, catalogs and booth graphics, delivered ready for the printer.',
		services: [['Illustrated menu', 450, 'project'], ['Catalog layout', 900, 'project'], ['Event booth graphics', 700, 'project']],
		work: [['Seasonal poster set', 102127], ['Studio catalog layout', 326503], ['Stationery color study', 1762851]] },
];

interface Buyer { industry: string; key: string; name: string; city: string; country: string; cat: Cat; team: number; since: number; about: string }

/** Buyer companies. The first one is also the company of a demo buyer. */
const BUYERS: Buyer[] = [
	{ key: 'hanbit', industry: 'Retail', name: 'Hanbit Coffee Roasters', city: 'Seoul', country: 'South Korea', cat: 'BUSINESS_SERVICES', team: 14, since: 2016, about: 'A Seoul coffee roaster with two cafes and an online shop for beans.' },
	{ key: 'riverside', industry: 'Healthcare', name: 'Riverside Family Clinic', city: 'Boston', country: 'United States', cat: 'BUSINESS_SERVICES', team: 22, since: 2009, about: 'A neighbourhood clinic for children and adults with four doctors.' },
	{ key: 'oakline', industry: 'Manufacturing', name: 'Oakline Furniture Workshop', city: 'Daejeon', country: 'South Korea', cat: 'DESIGN_AND_CREATIVE', team: 9, since: 2012, about: 'A small workshop that builds solid wood furniture to order.' },
	{ key: 'mapo', industry: 'Education', name: 'Mapo Kids Academy', city: 'Seoul', country: 'South Korea', cat: 'BUSINESS_SERVICES', team: 18, since: 2015, about: 'An after-school academy for elementary students in Mapo.' },
];

const COMMENTS: Array<[number, string]> = [
	[5, 'Clear plan, weekly updates and delivered when promised.'],
	[5, 'They asked good questions first. The result needed almost no changes.'],
	[4, 'Good work. One step took a few days longer, and they told us early.'],
	[5, 'Friendly and precise. We will order again.'],
	[4, 'Solid result and fair price. The handover notes were helpful.'],
	[5, 'Our team could use it from the first day.'],
];
const PAST_JOBS: Record<Cat, string[]> = {
	IT_AND_SOFTWARE: ['New company website', 'Booking form for our customers', 'Sales report automation'],
	BUSINESS_SERVICES: ['Yearly tax filing', 'Supplier contract review', 'Hiring plan for two roles'],
	MARKETING_AND_SALES: ['Spring promotion campaign', 'Monthly newsletter setup', 'Search ads for a new product'],
	DESIGN_AND_CREATIVE: ['Logo refresh', 'Product video for the website', 'Printed menu and flyers'],
};

const models = (conn: Connection) => {
	const model = (name: string, schema: Schema): Model<any> => (conn.models[name] as Model<any>) || conn.model(name, schema);
	return {
		User: model('User', UserSchema),
		Org: model('Organization', OrganizationSchema),
		Job: model('ServiceRequest', ServiceRequestSchema),
		Quote: model('Quote', QuoteSchema),
		Order: model('Order', OrderSchema),
		Rating: model('Rating', RatingSchema),
		Note: model('Notification', NotificationSchema),
		Chat: model('ChatMessage', ChatMessageSchema),
	};
};

type Ids = { userId: Types.ObjectId; orgId: Types.ObjectId };
const sharedIds = (key: string): Ids => ({ userId: oid(`user:${key}`), orgId: oid(`org:${key}`) });

/** Invented addresses: example.com can never belong to a real company. */
const website = (key: string) => `https://${key}.example.com`;

const providerOrg = (p: Provider, site: string) => ({
	organizationName: p.name, orgType: 'SERVICE_PROVIDER', orgStatus: 'ACTIVE',
	orgCountry: p.country, orgCity: p.city, categoryId: [p.cat], subCategory: p.subs, orgSkills: p.skills,
	organizationDescription: p.bio.split('. ')[0].replace(/\.?$/, '.'), bio: p.bio,
	organizationHourlyRate: p.rate, minProjectSize: p.min, organizationTeamSize: p.team, establishmentYear: p.since,
	organizationImage: `${site}/demo/logos/${p.key}.svg`,
	orgServices: p.services.map(([name, price, unit]) => ({ name, price, unit })),
	organizationWebsiteUrl: website(p.key),
	orgPortfolio: p.work.map(([title, photo]) => ({ title, image: `${site}/demo/portfolio/pexels-${photo}.jpg` })),
});
const buyerOrg = (x: Buyer, logo: string, site: string) => ({
	organizationName: x.name, orgType: 'BUYER', orgStatus: 'ACTIVE', orgCountry: x.country, orgCity: x.city,
	organizationIndustry: x.industry, organizationDescription: x.about, categoryId: [x.cat], organizationTeamSize: x.team, establishmentYear: x.since,
	organizationWebsiteUrl: website(logo),
	organizationImage: `${site}/demo/logos/${logo}.svg`,
});
const marketOrg = (p: (typeof MARKET_PROVIDERS)[number], site: string) => ({
	...providerOrg({ ...p, work: [] }, site),
	orgResponseTimeAvg: p.replyHours,
	orgPortfolio: p.photos.map((title, i) => ({ title, image: `${site}/demo/market/${p.key}-${i + 1}.webp` })),
});
/** Portraits of models (public/demo/CREDITS.md). */
const face = (key: string, site: string) => `${site}/demo/people/${key}.webp`;

/** Collects one set of records. `prefix` keeps the ids of each sandbox apart. */
function builder(prefix: string) {
	const docs: Record<'users' | 'orgs' | 'jobs' | 'quotes' | 'orders' | 'ratings' | 'notes', any[]> = { users: [], orgs: [], jobs: [], quotes: [], orders: [], ratings: [], notes: [] };
	const account = (ids: Ids, nick: string, role: 'BUYER' | 'PROVIDER', password: string, org: any, image: string) => {
		docs.users.push({ _id: ids.userId, userNick: nick, userEmail: `${nick}@demo.test`, userPassword: password, userRole: role, userStatus: 'ACTIVE', userAuthType: 'EMAIL', userImage: image, userOrganizationId: ids.orgId, userOrgCount: 1 });
		docs.orgs.push({ ...org, _id: ids.orgId, orgOwnerUserId: ids.userId });
	};
	const job = (key: string, buyer: Ids, title: string, status: string, cat: string, sub: string, budget: number, age: number, deadline: number) => {
		const _id = oid(`${prefix}job:${key}`);
		docs.jobs.push({
			_id, reqTitle: title, reqDescription: `${title}. We are looking for a reliable provider with a clear price and a realistic timeline.`,
			reqBuyerOrgId: buyer.orgId, reqCreatedByUserId: buyer.userId, reqStatus: status, reqCategory: cat, reqSubCategory: sub,
			reqBudgetRange: `$${budget.toLocaleString('en-US')}`, reqDeadline: days(deadline), createdAt: days(-age), updatedAt: days(-Math.max(0, age - 3)),
		});
		return { _id, buyer };
	};
	type Job = ReturnType<typeof job>;
	const quote = (j: Job, provider: Ids, status: string, amount: number, age: number, valid = 21) => {
		const _id = oid(`${prefix}quote:${String(j._id)}:${String(provider.orgId)}`);
		docs.quotes.push({
			_id, quoteServiceReqId: j._id, quoteProviderOrgId: provider.orgId, quoteCreatedByUserId: provider.userId,
			quoteMessage: 'We can do this. The price includes one round of changes and a short handover.',
			quoteStatus: status, quoteAmount: amount, quoteValidUntil: days(valid), createdAt: days(-age), updatedAt: days(-age),
		});
		return { _id, j, provider, amount, age };
	};
	const order = (q: ReturnType<typeof quote>, status: string) => {
		const _id = oid(`${prefix}order:${String(q._id)}`);
		docs.orders.push({
			_id, orderBuyerOrgId: q.j.buyer.orgId, orderProviderOrgId: q.provider.orgId, orderServiceReqId: q.j._id,
			orderQuoteId: q._id, orderCreatedByUserId: q.j.buyer.userId, orderStatus: status, orderAmount: q.amount,
			createdAt: days(-Math.max(0, q.age - 2)), updatedAt: days(-Math.max(0, q.age - 12)),
		});
		return _id;
	};
	/** One review per buyer and provider, always of a completed order. */
	const review = (orderId: Types.ObjectId, buyer: Ids, provider: Ids, i: number, age: number) => {
		const [rating, comment] = COMMENTS[i % COMMENTS.length];
		docs.ratings.push({ _id: oid(`${prefix}rating:${String(buyer.userId)}:${String(provider.orgId)}`), userId: buyer.userId, orgId: provider.orgId, rating, comment, orderId, createdAt: days(-age), updatedAt: days(-age) });
	};
	/** Past jobs with a completed order and a review, so a provider profile is not empty. */
	const history = (p: Provider, provider: Ids, i: number, buyers: Array<[string, Ids]>) => {
		buyers.slice(0, 2 + (i % 2)).forEach(([buyerKey, buyer], k) => {
			const age = 60 + i * 7 + k * 23;
			const j = job(`past:${p.key}:${buyerKey}`, buyer, PAST_JOBS[p.cat][k], 'CLOSED', p.cat, p.subs[0], p.min + 600, age + 20, -age + 10);
			review(order(quote(j, provider, 'ACCEPTED', p.min + 150 * (k + 1), age + 18), 'COMPLETED'), buyer, provider, i + k, age);
		});
	};
	return { docs, account, job, quote, order, review, history };
}

/** Totals follow from the records, then everything is inserted with the given marks. */
async function save(conn: Connection, docs: ReturnType<typeof builder>['docs'], marks: Record<string, unknown>) {
	const m = models(conn);
	for (const org of docs.orgs) {
		const mine = docs.ratings.filter((r) => String(r.orgId) === String(org._id));
		org.reviewsCount = mine.length;
		org.totalRatingValue = mine.reduce((sum, r) => sum + r.rating, 0);
		org.orgAverageRating = mine.length ? Math.round((org.totalRatingValue / mine.length) * 10) / 10 : 0;
		org.orgTotalProjects = docs.orders.filter((o) => o.orderStatus === 'COMPLETED' && String(o.orderProviderOrgId) === String(org._id)).length;
	}
	for (const j of docs.jobs) j.reqTotalQuotes = docs.quotes.filter((q) => String(q.quoteServiceReqId) === String(j._id)).length;
	// timestamps: false keeps our past createdAt dates; the schema still fills in the defaults.
	const insert = async (model: Model<any>, list: any[]) => {
		if (list.length) await model.insertMany(list.map((d) => ({ createdAt: new Date(), updatedAt: new Date(), ...d, isDemo: true, ...marks })), { timestamps: false } as any);
	};
	await insert(m.User, docs.users);
	await insert(m.Org, docs.orgs);
	await insert(m.Job, docs.jobs);
	await insert(m.Quote, docs.quotes);
	await insert(m.Order, docs.orders);
	await insert(m.Rating, docs.ratings);
	await insert(m.Note, docs.notes);
}

// Nobody knows this password: demo accounts are entered with demoLogin only. Hashed once per process.
let hashed: Promise<string> | undefined;
const unusablePassword = () => (hashed ||= bcrypt.genSalt().then((salt) => bcrypt.hash(randomBytes(32).toString('hex'), salt)));

/**
 * Deletes and rebuilds the SHARED demo companies, with fresh dates. Never touches a real record or a sandbox.
 * Used by the seed script and the daily batch job.
 */
export async function resetDemoData(conn: Connection, site: string): Promise<Record<string, number>> {
	const m = models(conn);
	for (const model of [m.Order, m.Quote, m.Job, m.Rating, m.Note, m.Chat, m.Org, m.User]) await model.deleteMany({ isDemo: true, demoSandboxId: null });

	const password = await unusablePassword();
	const b = builder('');
	for (const p of PROVIDERS) b.account(sharedIds(p.key), `showcase-${p.key}`, 'PROVIDER', password, providerOrg(p, site), face(p.key, site));
	for (const x of BUYERS) b.account(sharedIds(x.key), `showcase-${x.key}`, 'BUYER', password, buyerOrg(x, x.key, site), face(x.key, site));
	// No past jobs for these: they must not get reviews or ratings.
	for (const p of MARKET_PROVIDERS) b.account(sharedIds(p.key), `showcase-${p.key}`, 'PROVIDER', password, marketOrg(p, site), `${site}/demo/logos/${p.key}.svg`);
	const buyers = ['riverside', 'oakline', 'mapo'].map((key): [string, Ids] => [key, sharedIds(key)]);
	PROVIDERS.forEach((p, i) => b.history(p, sharedIds(p.key), i, buyers));
	await save(conn, b.docs, {});

	const { orgs, jobs, quotes, orders, ratings } = b.docs;
	return { organizations: orgs.length, requests: jobs.length, quotes: quotes.length, orders: orders.length, reviews: ratings.length };
}

/**
 * Builds one visitor's sandbox: a buyer AND a provider that work with each other, so the visitor can switch sides
 * and see the same request, quote, order and chat. Returns the id of the account for the chosen side.
 */
export async function buildSandbox(conn: Connection, sandbox: { sandboxId: string; expiresAt?: Date }, role: 'BUYER' | 'PROVIDER', site: string): Promise<Types.ObjectId> {
	const short = sandbox.sandboxId.slice(-6);
	const password = await unusablePassword();
	const b = builder(`${sandbox.sandboxId}:`);
	const buyer: Ids = { userId: oid(`${sandbox.sandboxId}:user`), orgId: oid(`${sandbox.sandboxId}:org`) };
	const provider: Ids = { userId: oid(`${sandbox.sandboxId}:provider-user`), orgId: oid(`${sandbox.sandboxId}:provider-org`) };
	const template = PROVIDERS.find((p) => p.key === 'dalbit')!;

	// Company names and websites are unique in the database, so each sandbox company gets its own short code.
	b.account(buyer, `demo-buyer-${sandbox.sandboxId}`, 'BUYER', password, { ...buyerOrg({ ...BUYERS[0], name: `Maru Coffee Roasters · ${short}` }, 'maru', site), organizationWebsiteUrl: website(`maru-${short}`) }, face('demo-buyer', site));
	b.account(provider, `demo-provider-${sandbox.sandboxId}`, 'PROVIDER', password, { ...providerOrg({ ...template, key: 'haneul', name: `Haneul Digital Studio · ${short}` }, site), organizationWebsiteUrl: website(`haneul-${short}`) }, face('demo-provider', site));

	sandboxTemplate(b, buyer, provider);
	b.history(template, provider, 1, ['riverside', 'oakline', 'mapo'].map((key): [string, Ids] => [key, sharedIds(key)]));

	await save(conn, b.docs, { demoSandboxId: sandbox.sandboxId });
	return role === 'BUYER' ? buyer.userId : provider.userId;
}

/** Work between the two demo accounts (every order step), plus other companies on both sides. */
function sandboxTemplate(b: ReturnType<typeof builder>, me: Ids, mine: Ids) {
	const [bluefinch, jeju, komorebi, namsan, seorak, riverside, oakline, mapo] = ['bluefinch', 'jeju', 'komorebi', 'namsan', 'seorak', 'riverside', 'oakline', 'mapo'].map(sharedIds);
	const IT: Cat = 'IT_AND_SOFTWARE';
	const WEB = 'WEB_APP_DEVELOPMENT';
	b.job('draft', me, 'Loyalty card app for regular customers', 'DRAFT', IT, WEB, 4000, 2, 60);

	// the buyer's open requests, waiting for a decision
	const open1 = b.job('open-shop', me, 'Online shop for our coffee beans', 'OPEN', IT, WEB, 5000, 5, 45);
	const first = b.quote(open1, mine, 'PENDING', 4600, 3);
	b.quote(open1, bluefinch, 'PENDING', 5200, 2);
	const open2 = b.job('open-brand', me, 'New packaging for our house blend', 'OPEN', 'DESIGN_AND_CREATIVE', 'VISUAL_IDENTITY_AND_BRANDING', 1800, 9, 30);
	b.quote(open2, jeju, 'PENDING', 1600, 6);
	b.quote(open2, komorebi, 'PENDING', 1350, 4);
	const open3 = b.job('open-ads', me, 'Ads for the second store opening', 'OPEN', 'MARKETING_AND_SALES', 'DIGITAL_MARKETING', 1500, 1, 25);
	b.quote(open3, namsan, 'PENDING', 1400, 0);
	const old = b.job('expired', me, 'Text reminders for our coffee club', 'OPEN', IT, WEB, 2000, 40, 15);
	b.quote(old, mine, 'EXPIRED', 2300, 38, -5);

	const tablet = b.job('tablet', me, 'Tablet menu for the counter', 'ACTIVE', IT, WEB, 2200, 34, 20);
	b.quote(tablet, mine, 'REJECTED', 2400, 32);
	b.order(b.quote(tablet, bluefinch, 'ACCEPTED', 2100, 31), 'IN_PROGRESS');

	// every order step between the two demo accounts
	const step = (key: string, title: string, jobStatus: string, quoteStatus: string, orderStatus: string, amount: number, age: number, deadline: number) => {
		const q = b.quote(b.job(key, me, title, jobStatus, IT, WEB, amount + 300, age, deadline), mine, quoteStatus, amount, age - 1);
		b.order(q, orderStatus);
		return q;
	};
	const accepted = step('new', 'Table booking page', 'ACTIVE', 'ACCEPTED', 'NEW', 1900, 6, 35);
	step('progress', 'Wholesale order form', 'ACTIVE', 'ACCEPTED', 'IN_PROGRESS', 2800, 18, 24);
	step('delivered', 'Website speed and mobile fixes', 'ACTIVE', 'ACCEPTED', 'DELIVERED', 900, 27, 8);
	// completed and not yet reviewed, so the visitor can write a review
	step('done', 'New website for our shop', 'COMPLETED', 'ACCEPTED', 'COMPLETED', 3600, 95, -40);
	// already reviewed, so the page also shows what a saved review looks like
	b.review(b.order(b.quote(b.job('closed', me, 'Gift card page', 'CLOSED', IT, WEB, 1500, 140, -90), seorak, 'ACCEPTED', 1200, 139), 'COMPLETED'), me, seorak, 0, 100);
	step('cancelled', 'Delivery tracking page', 'CANCELLED', 'CANCELLED', 'CANCELLED', 1700, 66, -10);

	// finished with a shared company and not reviewed, so its profile can be reviewed too
	b.order(b.quote(b.job('shared-done', me, 'Staff schedule page', 'CLOSED', IT, WEB, 1500, 120, -70), sharedIds('dalbit'), 'ACCEPTED', 1300, 118), 'COMPLETED');

	// other buyers' open jobs for the provider side
	const clinic = b.job('open-clinic', riverside, 'Online appointment booking for our clinic', 'OPEN', IT, WEB, 3800, 2, 50);
	b.quote(clinic, seorak, 'PENDING', 3900, 1);
	b.job('open-catalog', oakline, 'Product catalog website with quote requests', 'OPEN', IT, WEB, 2900, 1, 40);
	b.job('open-report', mapo, 'Attendance and payment reports', 'OPEN', IT, 'DATA_AND_AI', 1600, 3, 28);
	const parents = b.job('open-parents', mapo, 'Parent portal for class schedules', 'OPEN', IT, WEB, 4200, 4, 55);
	b.quote(parents, mine, 'PENDING', 4100, 3);

	b.docs.notes.push({ _id: oid(`${String(me.userId)}:note`), type: 'QUOTE_SENT', message: 'A new quote arrived for "Online shop for our coffee beans".', messageKey: 'QUOTE_RECEIVED', messageArg: 'Online shop for our coffee beans', receiverUserId: me.userId, senderUserId: mine.userId, relatedQuoteId: first._id, read: false });
	b.docs.notes.push({ _id: oid(`${String(mine.userId)}:note`), type: 'QUOTE_ACCEPTED', message: 'Your quote for "Table booking page" was accepted.', messageKey: 'QUOTE_ACCEPTED_TITLE', messageArg: 'Table booking page', receiverUserId: mine.userId, senderUserId: me.userId, relatedQuoteId: accepted._id, read: false });
}
