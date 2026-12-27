/**
 * Builds (or rebuilds) the demo marketplace and the two demo accounts. Only records marked isDemo are touched.
 *
 *   local:      npm run seed:showcase
 *   production: node dist/seed/scripts/seed-showcase.js --target=prod --confirm   (see deploy/README-server.md)
 */
import mongoose from 'mongoose';
import { getMongoConfig } from '../apps/nestar-api/src/database/mongo-config';
import { resetDemoData, siteUrl } from '../apps/nestar-api/src/demo/demo-data';
import { checkSeedTarget } from '../apps/nestar-api/src/demo/seed-target';

async function main() {
	const config = getMongoConfig();
	const target = checkSeedTarget(process.argv.slice(2), process.env, config);
	// The script writes demo records only: it does not create or change indexes or collections' settings.
	await mongoose.connect(config.uri, { autoIndex: false });
	console.log(`[showcase] Connected to database "${config.dbName}" (${target})`);
	console.log('[showcase] Done:', await resetDemoData(mongoose.connection, siteUrl()));
	await mongoose.disconnect();
}

main().catch(async (err) => {
	console.error(String(err?.message || err));
	await mongoose.disconnect().catch(() => undefined);
	process.exit(1);
});
