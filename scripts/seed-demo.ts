/**
 * npm run seed:demo  ->  adds DEMO providers (10 per category, 40 in total) to the LOCAL dev database.
 *
 * All names, people and prices are invented. It is only for looking at the marketplace locally.
 * Safe to run twice: a provider is found by its name and only created if missing (nothing is overwritten).
 * Refuses to run unless the database is local (host mongo / localhost / 127.0.0.1) and its name ends with "_dev".
 * The demo accounts get a random password, so nobody can log in with them.
 */
import { randomBytes } from 'crypto';
import mongoose from 'mongoose';
import * as bcrypt from 'bcryptjs';
import { getMongoConfig } from '../apps/nestar-api/src/database/mongo-config';
import UserSchema from '../apps/nestar-api/src/schemas/User.model';
import OrganizationSchema from '../apps/nestar-api/src/schemas/Organization.model';

const LOCAL_HOSTS = ['mongo', 'localhost', '127.0.0.1'];

function refuseUnsafe() {
	if (process.env.NODE_ENV === 'production') {
		throw new Error('[demo] Refusing to run: NODE_ENV is production.');
	}
	const config = getMongoConfig();
	const notLocal = config.hosts.some((h) => !LOCAL_HOSTS.includes(h.split(':')[0]));
	if (notLocal || !config.dbName.endsWith('_dev')) {
		throw new Error('[demo] Refusing to run: only a local database whose name ends with "_dev" is allowed.');
	}
	return config;
}

// [name, subcategory, city, country, hourly USD (0 = price on request), rating, reviews (0 = "New"), verified, description, skills]
type Row = [string, string, string, string, number, number, number, boolean, string, string];

const PROVIDERS: Record<string, Row[]> = {
	IT_AND_SOFTWARE: [
		['Hangang Web Works', 'WEB_APP_DEVELOPMENT', 'Seoul', 'South Korea', 65, 4.8, 31, true, 'Online shops and booking sites that load fast on phones.', 'React, Next.js, Payments'],
		['Kestrel Apps', 'WEB_APP_DEVELOPMENT', 'Austin', 'United States', 120, 4.6, 18, true, 'iOS and Android apps for service businesses.', 'React Native, Swift, Kotlin'],
		['Nordlicht Software', 'WEB_APP_DEVELOPMENT', 'Hamburg', 'Germany', 95, 0, 0, false, 'Internal tools that replace your spreadsheets.', 'TypeScript, PostgreSQL, APIs'],
		['Monsoon Data Co', 'DATA_AND_AI', 'Pune', 'India', 40, 4.7, 44, true, 'Sales dashboards and simple demand forecasts.', 'Python, Power BI, SQL'],
		['Tidepool Analytics', 'DATA_AND_AI', 'Busan', 'South Korea', 80, 4.9, 12, true, 'AI helpers for customer emails and documents.', 'LLM, Python, Automation'],
		['Brightbench QA', 'SOFTWARE_TESTING_AND_QA', 'Manchester', 'United Kingdom', 55, 4.5, 27, false, 'Manual and automated testing before you launch.', 'Playwright, Test plans, Mobile QA'],
		['Sakura Test Lab', 'SOFTWARE_TESTING_AND_QA', 'Osaka', 'Japan', 70, 0, 0, true, 'Release testing in Japanese and English.', 'Regression, Localization, Selenium'],
		['Cloudharbor Ops', 'INFRASTRUCTURE_AND_CLOUD', 'Incheon', 'South Korea', 110, 4.8, 22, true, 'Cloud setup, backups and monitoring for small teams.', 'AWS, Docker, CI/CD'],
		['Rivet Systems', 'INFRASTRUCTURE_AND_CLOUD', 'Denver', 'United States', 180, 4.4, 9, false, 'Server moves to the cloud with no weekend surprises.', 'Azure, Networking, Security'],
		['Lumen Stack Studio', 'WEB_APP_DEVELOPMENT', 'Lyon', 'France', 0, 5.0, 6, true, 'Custom web products, priced per project.', 'Vue, Node.js, UX'],
	],
	BUSINESS_SERVICES: [
		['Maple Ledger Accounting', 'FINANCIAL_AND_LEGAL', 'Seoul', 'South Korea', 75, 4.9, 53, true, 'Bookkeeping, tax filing and payroll for small companies.', 'Bookkeeping, Tax, Payroll'],
		['Ashford & Vale Legal', 'FINANCIAL_AND_LEGAL', 'London', 'United Kingdom', 220, 4.7, 29, true, 'Plain-English contracts and supplier agreements.', 'Contracts, GDPR, Trademarks'],
		['Kanzlei Brunnen', 'FINANCIAL_AND_LEGAL', 'Munich', 'Germany', 0, 0, 0, true, 'Company setup and employment law advice.', 'Company law, Employment, German'],
		['Northfield Strategy', 'STRATEGY_AND_CONSULTING', 'Chicago', 'United States', 250, 4.8, 17, true, 'Growth plans a ten-person team can really follow.', 'Planning, Pricing, Market research'],
		['Jade Bridge Consulting', 'STRATEGY_AND_CONSULTING', 'Shanghai', 'China', 130, 4.3, 11, false, 'Help entering Asian markets and finding partners.', 'Market entry, Sourcing, Negotiation'],
		['Peoplecraft HR', 'HR_AND_OPERATIONS', 'Daegu', 'South Korea', 60, 4.6, 34, true, 'Hiring, onboarding and HR rules without a full-time HR team.', 'Recruiting, Onboarding, Policies'],
		['Opsmith Partners', 'HR_AND_OPERATIONS', 'Bristol', 'United Kingdom', 90, 0, 0, false, 'We map your daily work and remove the slow steps.', 'Process design, SOPs, Training'],
		['Sparrow Virtual Desk', 'ADMIN_AND_VIRTUAL_SUPPORT', 'Jaipur', 'India', 18, 4.5, 76, true, 'Virtual assistants for calendars, email and data entry.', 'Email, Data entry, Scheduling'],
		['Kite Office Support', 'ADMIN_AND_VIRTUAL_SUPPORT', 'Fukuoka', 'Japan', 30, 4.9, 8, false, 'Bilingual admin help for customer messages and bookings.', 'Customer support, Booking, Japanese'],
		['Cedar Gate Advisors', 'FINANCIAL_AND_LEGAL', 'Paris', 'France', 160, 4.2, 14, false, 'Cash-flow forecasts and investor-ready numbers.', 'Cash flow, Budgeting, Fundraising'],
	],
	MARKETING_AND_SALES: [
		['Orange Kite Marketing', 'DIGITAL_MARKETING', 'Seoul', 'South Korea', 70, 4.7, 41, true, 'Search and social ads with a clear monthly report.', 'Google Ads, Meta Ads, Analytics'],
		['Beacon Lane Digital', 'DIGITAL_MARKETING', 'Boston', 'United States', 140, 4.9, 23, true, 'SEO that brings local customers to your door.', 'SEO, Local search, Analytics'],
		['Feedwell Social', 'SOCIAL_MEDIA_MANAGEMENT', 'Busan', 'South Korea', 35, 4.4, 19, false, 'Three posts a week, photos and replies included.', 'Instagram, TikTok, Community'],
		['Chirp Collective', 'SOCIAL_MEDIA_MANAGEMENT', 'Glasgow', 'United Kingdom', 50, 0, 0, true, 'Social accounts run for cafes, shops and clinics.', 'Content calendar, Reels, Replies'],
		['Inkwell Copy House', 'CONTENT_AND_COPYWRITING', 'Portland', 'United States', 85, 5.0, 15, true, 'Website text and newsletters that sound like you.', 'Copywriting, Email, Editing'],
		['Plume & Page', 'CONTENT_AND_COPYWRITING', 'Nantes', 'France', 45, 4.6, 32, false, 'Articles and product pages in French and English.', 'Blogging, Translation, SEO writing'],
		['Dealflow Partners', 'SALES_AND_LEAD_GEN', 'Berlin', 'Germany', 105, 4.3, 10, true, 'Finds and qualifies B2B leads for your sales calls.', 'Outbound, CRM, LinkedIn'],
		['Saffron Leadworks', 'SALES_AND_LEAD_GEN', 'Bengaluru', 'India', 25, 4.5, 58, false, 'Lead lists and first outreach at a fair price.', 'Lead research, Cold email, HubSpot'],
		['Lantern Growth', 'DIGITAL_MARKETING', 'Tokyo', 'Japan', 0, 4.8, 7, true, 'Launch campaigns for brands new to Japan.', 'Launch, Influencers, Localization'],
		['Summit Pitch Co', 'SALES_AND_LEAD_GEN', 'Toronto', 'United States', 290, 0, 0, false, 'Sales training and pitch coaching for founders.', 'Sales training, Pitch decks, Coaching'],
	],
	DESIGN_AND_CREATIVE: [
		['Persimmon Brand Studio', 'VISUAL_IDENTITY_AND_BRANDING', 'Seoul', 'South Korea', 90, 4.9, 37, true, 'Logos and brand guides for new shops and startups.', 'Logo, Brand guide, Packaging'],
		['Folk & Form', 'VISUAL_IDENTITY_AND_BRANDING', 'Leeds', 'United Kingdom', 75, 4.6, 21, false, 'Friendly identities for food and craft businesses.', 'Branding, Naming, Signage'],
		['Quietgrid UX', 'UI_UX_AND_WEB_DESIGN', 'Berlin', 'Germany', 125, 4.8, 26, true, 'App and website design tested with real users.', 'Figma, User testing, Design systems'],
		['Pixelmoor Design', 'UI_UX_AND_WEB_DESIGN', 'Seattle', 'United States', 150, 0, 0, true, 'Landing pages designed to turn visits into enquiries.', 'Landing pages, Figma, Webflow'],
		['Tangerine Motion', 'MOTION_AND_VIDEO', 'Incheon', 'South Korea', 100, 4.7, 16, true, 'Short product videos and animated explainers.', 'After Effects, Editing, Storyboards'],
		['Slowreel Films', 'MOTION_AND_VIDEO', 'Kyoto', 'Japan', 0, 5.0, 4, false, 'Company story videos, filmed and edited.', 'Filming, Interviews, Color'],
		['Inkberry Illustration', 'ILLUSTRATION_AND_PRINT', 'Mumbai', 'India', 30, 4.5, 49, false, 'Custom illustrations for menus, books and packaging.', 'Illustration, Menus, Packaging'],
		['Papercrane Print House', 'ILLUSTRATION_AND_PRINT', 'Lille', 'France', 55, 4.4, 13, true, 'Flyers, catalogs and booth graphics, ready to print.', 'Print, Catalogs, Exhibition'],
		['Ember Lane Creative', 'VISUAL_IDENTITY_AND_BRANDING', 'San Diego', 'United States', 200, 4.8, 33, true, 'Full rebrands for companies that have outgrown their look.', 'Rebranding, Art direction, Strategy'],
		['Mosaic Web Atelier', 'UI_UX_AND_WEB_DESIGN', 'Daejeon', 'South Korea', 45, 0, 0, false, 'Clean, affordable website design for small teams.', 'Web design, Wireframes, Accessibility'],
	],
};

async function main() {
	const { uri, dbName } = refuseUnsafe();
	await mongoose.connect(uri);
	console.log(`[demo] Connected to database "${dbName}"`);

	const User = mongoose.model('User', UserSchema);
	const Organization = mongoose.model('Organization', OrganizationSchema);
	const hash = await bcrypt.hash(randomBytes(24).toString('hex'), await bcrypt.genSalt());
	let created = 0;

	for (const [category, rows] of Object.entries(PROVIDERS)) {
		for (const [name, sub, city, country, rate, , , verified, description, skills] of rows) {
			if (await Organization.exists({ organizationName: name })) continue;
			const nick = `demo_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
			const user: any = await User.findOneAndUpdate(
				{ userNick: nick },
				{
					$setOnInsert: {
						userNick: nick,
						userEmail: `${nick}@demo.test`,
						userPassword: hash,
						userRole: 'PROVIDER',
						userStatus: 'ACTIVE',
						userAuthType: 'EMAIL',
						userOrgCount: 1,
					},
				},
				{ upsert: true, returnDocument: 'after' },
			);
			const org = await Organization.create({
				organizationName: name,
				orgType: 'SERVICE_PROVIDER',
				orgStatus: 'ACTIVE',
				orgOwnerUserId: user._id,
				orgCountry: country,
				orgCity: city,
				organizationDescription: description,
				orgVerified: verified,
				categoryId: [category],
				subCategory: [sub],
				orgSkills: skills.split(', '),
				organizationHourlyRate: rate,
				// No numbers without written reviews behind them: these sample companies show as "New".
				orgAverageRating: 0,
				reviewsCount: 0,
				totalRatingValue: 0,
			} as any);
			await User.updateOne({ _id: user._id }, { $set: { userOrganizationId: org._id } });
			created++;
		}
	}

	console.log(`[demo] Done. New demo providers this run: ${created}. (0 = they were already there.)`);
	await mongoose.disconnect();
}

main().catch(async (err) => {
	console.error(String(err?.message || err));
	await mongoose.disconnect().catch(() => undefined);
	process.exit(1);
});
