/**
 * Adds the 6 starter articles. Only missing ones are added; nothing is changed or deleted.
 * An admin must exist first (create-admin): it becomes the author.
 *
 *   local:      npm run seed:articles
 *   production: node dist/seed/scripts/seed-articles.js --target=prod --confirm   (see deploy/README-server.md)
 */
import mongoose from 'mongoose';
import { getMongoConfig } from '../apps/nestar-api/src/database/mongo-config';
import { checkSeedTarget } from '../apps/nestar-api/src/demo/seed-target';
import { seedArticles } from '../apps/nestar-api/src/libs/seed-articles';
import ArticleSchema from '../apps/nestar-api/src/schemas/Article.model';
import UserSchema from '../apps/nestar-api/src/schemas/User.model';

async function main() {
	const config = getMongoConfig();
	const target = checkSeedTarget(process.argv.slice(2), process.env, config);
	await mongoose.connect(config.uri, { autoIndex: false });
	console.log(`[seed-articles] Connected to database "${config.dbName}" (${target})`);
	const users = mongoose.model<any>('User', UserSchema);
	const admin: any = await users.findOne({ userRole: 'ADMIN', userStatus: 'ACTIVE' }, { _id: 1 }).lean();
	if (!admin) throw new Error('No admin yet. Run create-admin first.');
	const added = await seedArticles(mongoose.model('Article', ArticleSchema), admin._id);
	console.log(`[seed-articles] Added ${added.length}: ${added.join(', ') || 'nothing (all there already)'}`);
	await mongoose.disconnect();
}

main().catch(async (err) => {
	console.error(`[seed-articles] ${err?.message || err}`);
	await mongoose.disconnect().catch(() => undefined);
	process.exit(1);
});
