import type { MongoConfig } from '../database/mongo-config';

const LOCAL_HOSTS = ['mongo', 'localhost', '127.0.0.1'];

/**
 * Where may the demo seed run? Throws unless it is clearly allowed.
 *  - no flags:                local database whose name ends with "_dev"
 *  - --target=prod --confirm: the production database (NODE_ENV=production and FRONTEND_URL set)
 */
export function checkSeedTarget(args: string[], env: NodeJS.ProcessEnv, config: Pick<MongoConfig, 'hosts' | 'dbName'>): 'prod' | 'local' {
	const unknown = args.filter((a) => a !== '--target=prod' && a !== '--confirm');
	if (unknown.length) throw new Error(`[showcase] Unknown option: ${unknown.join(' ')}`);
	const prod = args.includes('--target=prod');
	if (prod !== args.includes('--confirm')) throw new Error('[showcase] Production needs both --target=prod and --confirm.');

	if (prod) {
		if (env.NODE_ENV !== 'production') throw new Error('[showcase] --target=prod needs NODE_ENV=production.');
		// The demo pictures are loaded from the website, so its real address must be known.
		if (!env.FRONTEND_URL?.startsWith('https://')) throw new Error('[showcase] Set FRONTEND_URL to the https address of the website.');
		return 'prod';
	}
	if (env.NODE_ENV === 'production') throw new Error('[showcase] NODE_ENV is production: use --target=prod --confirm.');
	if (config.hosts.some((h) => !LOCAL_HOSTS.includes(h.split(':')[0])) || !config.dbName.endsWith('_dev')) {
		throw new Error('[showcase] Without --target=prod only a local database ending with "_dev" is allowed.');
	}
	return 'local';
}
