/**
 * Seeds 10 real FAQs into the LOCAL dev database through the real admin API (adminLogin + createCSFAQ).
 * Refuses to run against anything but localhost. Questions that already exist are skipped.
 *
 *   node backend/scripts/seed-faqs.mjs
 *
 * Admin password: SEED_ADMIN_PASSWORD (default: the documented local dev password).
 */
const API = process.env.SEED_API_URL || 'http://localhost:4001/graphql';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@seed.test';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'Dev12345';

if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(API)) {
	console.error('Refusing to run: this seed only works against a LOCAL api (localhost).');
	process.exit(1);
}

const FAQS = [
	// ---- Buyers
	{
		category: 'Buyers',
		question: 'How do I post a job?',
		answer:
			'Log in with a buyer account and open "Post a job". Fill in a title, a description, the category, your budget, a deadline and how urgent it is. You can also describe the job in your own words in the AI box and let the assistant suggest the fields. Once the job is posted, providers can see it and send you quotes.',
	},
	{
		category: 'Buyers',
		question: 'When do quotes expire?',
		answer:
			'Every quote has a valid-until date. When that date has passed, the quote is marked as expired and you can no longer accept it. If a provider did not set a date, a waiting quote expires after 14 days. The check runs every hour. If you want an expired offer, ask the provider to send a new quote.',
	},
	{
		category: 'Buyers',
		question: 'How does the AI request assistant work, and what does it never do?',
		answer:
			'You write what you need in a few sentences and click "Fill with AI". The assistant suggests values for the form and can suggest up to three providers. It never posts a job for you, never overwrites what you typed yourself, and never guesses a budget or a date you did not give. If something is missing, it asks a question. It can make mistakes, so check every highlighted field before you post.',
	},
	{
		category: 'Buyers',
		question: 'What happens after I accept a quote?',
		answer:
			'An order is created and your other waiting quotes for that job are closed. The order moves through simple steps: New, In progress (the provider starts the work), Delivered (the provider says it is done) and Completed (you confirm it). You can cancel an order only while it is still New. You can follow every step on the Orders page.',
	},
	// ---- Providers
	{
		category: 'Providers',
		question: 'How do I become a provider?',
		answer:
			'Sign up and choose the provider role, then create your organization profile: name, category and subcategories, your hourly rate, a short description and your skills. When the profile is active, it appears in the marketplace and you can answer open jobs. A complete profile with clear skills gets more attention from buyers.',
	},
	{
		category: 'Providers',
		question: 'How do I send a quote?',
		answer:
			'Open the jobs list as a provider and choose a job that fits you. Write a short message, enter your amount and set a valid-until date. You can have one active quote per job. While the quote is still waiting, you can edit it or delete it. The buyer is notified when you send it.',
	},
	{
		category: 'Providers',
		question: 'What do I do when my quote is accepted?',
		answer:
			'You get a notification and a new order appears on your Orders page with the status New. Agree on the details with the buyer, then start the order when you begin. When the work is finished, mark the order as delivered. The buyer then confirms it as completed. Keep the buyer updated in between, because clear communication is the best way to a good rating.',
	},
	// ---- Account & safety
	{
		category: 'Account & safety',
		question: 'Are payments made on SMEConnect?',
		answer:
			'No. SMEConnect helps you find a provider, compare quotes and track the order, but it does not handle money. Buyer and provider agree on how and when to pay between themselves, outside the app. Agree on the amount and the payment steps in writing before the work starts, and never pay anyone who asks you to hurry.',
	},
	{
		category: 'Account & safety',
		question: 'How is my password protected?',
		answer:
			'Passwords are stored as hashes, never as plain text, so nobody on our team can read yours. After several wrong login attempts the login is paused for 15 minutes to stop guessing. Use a password you do not use anywhere else, and never share it, not even with support. We will never ask for it.',
	},
	{
		category: 'Account & safety',
		question: 'Is the live chat private?',
		answer:
			'No. The online message room is a public room, so other visitors can read what is written there. Do not share passwords, contact details or private business information in it. For anything personal, use the contact form on this page or the email address above.',
	},
];

async function gql(query, variables, token) {
	const res = await fetch(API, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
		body: JSON.stringify({ query, variables }),
	});
	const json = await res.json();
	if (json.errors) throw new Error(json.errors.map((e) => e.message).join('; '));
	return json.data;
}

const login = await gql(`mutation($input: AdminLoginInput!){ adminLogin(input:$input){ token } }`, {
	input: { userEmail: ADMIN_EMAIL, password: ADMIN_PASSWORD },
});
const token = login.adminLogin.token;

const existing = await gql(`{ getCSCenterContent { faqs { question } } }`);
const known = new Set(existing.getCSCenterContent.faqs.map((f) => f.question));

let order = 1;
for (const f of FAQS) {
	if (known.has(f.question)) {
		console.log(`skip (already there): ${f.question}`);
		order++;
		continue;
	}
	await gql(`mutation($input: CreateCSFAQInput!){ createCSFAQ(input:$input){ _id } }`, { input: { ...f, order: order++ } }, token);
	console.log(`created: [${f.category}] ${f.question}`);
}
