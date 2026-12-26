// Local dev DB only: gives the "Seed ..." demo data real-looking names. Safe to run again.
// Run: node scripts/rename-seed-data.mjs  (needs docker container b2b-mongo)
import { execFileSync } from 'node:child_process';

const TITLES = {
	'Seed job: company website': 'Website for a neighbourhood bakery',
	'Seed job: sales dashboard with AI': 'Sales dashboard for our online shop',
	'Seed job: new logo and brand guide': 'New logo and brand guide for our shop',
	'Seed job: draft marketing plan': 'Marketing plan for the spring season',
	'Seed job: contract review (in work)': 'Review of a supplier contract',
	'Seed job: mobile landing page (done)': 'Mobile landing page for a product launch',
	'Seed job: social campaign (closed)': 'Instagram campaign for the bakery',
	'Seed job: translation, cancelled': 'Translation of our price list into German',
	'Seed job: video intro (work started)': 'Intro video for cafe launch',
	'Seed job: data cleanup (delivered)': 'Clean up our customer spreadsheet',
};
const ORGS = {
	'Seed Buyer Co 1': 'Northgate Bakery & Cafe',
	'Seed Buyer Co 2': 'Linden Trade Supplies',
	'Seed Web Studio': 'Alder Web Studio',
	'Seed Data Labs': 'Fieldnote Data Labs',
	'Seed Brand Agency': 'Copperline Brand Agency',
	'Seed Growth Marketing': 'Brightside Growth Marketing',
	'Seed Legal Advisors': 'Fairmont Legal Advisors',
};
const js = `
const T=${JSON.stringify(TITLES)}, O=${JSON.stringify(ORGS)};
let n=0;
for (const [a,b] of Object.entries(T)) {
  n+=db.serviceRequests.updateMany({reqTitle:a},{$set:{reqTitle:b,reqDescription:b+'. Looking for a reliable provider with a clear quote and a realistic timeline.'}}).modifiedCount;
}
for (const [a,b] of Object.entries(O)) {
  n+=db.organizations.updateMany({organizationName:a},{$set:{organizationName:b,organizationDescription:b+' is a small team that cares about clear communication and on-time delivery.'}}).modifiedCount;
}
n+=db.quotes.updateMany({quoteMessage:/ \\(fake seed data\\)$/},[{$set:{quoteMessage:{$replaceAll:{input:'$quoteMessage',find:' (fake seed data)',replacement:''}}}}]).modifiedCount;
// far-future deadline -> a real date in 2027
n+=db.serviceRequests.updateMany({reqDeadline:{$gt:new Date('2029-01-01')}},{$set:{reqDeadline:new Date('2027-02-15T00:00:00Z')}}).modifiedCount;
print('updated '+n);
`;
console.log(execFileSync('docker', ['exec', process.env.MONGO_CONTAINER || 'b2b-mongo', 'mongosh', '--quiet', 'ServiceMarketplace_dev', '--eval', js]).toString());
