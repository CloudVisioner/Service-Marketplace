/**
 * Sets the cover of the 6 starter articles. Changes nothing else.
 *
 *   local:      npm run seed:covers
 *   production: node dist/seed/scripts/set-article-covers.js --target=prod --confirm   (see deploy/README-server.md)
 */
import mongoose from 'mongoose';
import { getMongoConfig } from '../apps/nestar-api/src/database/mongo-config';
import { checkSeedTarget } from '../apps/nestar-api/src/demo/seed-target';
import { setArticleCovers } from '../apps/nestar-api/src/libs/set-article-covers';
import ArticleSchema from '../apps/nestar-api/src/schemas/Article.model';

async function main() {
	const config = getMongoConfig();
	const target = checkSeedTarget(process.argv.slice(2), process.env, config);
	await mongoose.connect(config.uri, { autoIndex: false });
	console.log(`[covers] Connected to database "${config.dbName}" (${target})`);
	for (const line of await setArticleCovers(mongoose.model('Article', ArticleSchema))) console.log(`[covers] ${line}`);
	await mongoose.disconnect();
}

main().catch(async (err) => {
	console.error(`[covers] ${err?.message || err}`);
	await mongoose.disconnect().catch(() => undefined);
	process.exit(1);
});
