/**
 * Chooses the MongoDB connection for the API and the batch app (one rule for both).
 *
 * - NODE_ENV=production      -> MONGO_PROD
 * - anything else            -> MONGO_DEV
 * - the chosen variable is missing -> stop with a clear error (never use the other one)
 * - not production + a host that ends with "mongodb.net" (Atlas) -> stop. Local runs must never touch Atlas.
 *
 * Error messages and logs never contain the connection string, only variable names, the host and the database name.
 */
export interface MongoConfig {
	uri: string;
	variable: 'MONGO_PROD' | 'MONGO_DEV';
	mode: 'production' | 'development';
	hosts: string[];
	dbName: string;
}

export function getMongoConfig(): MongoConfig {
	const isProduction = process.env.NODE_ENV === 'production';
	const variable = isProduction ? 'MONGO_PROD' : 'MONGO_DEV';
	const uri = (process.env[variable] || '').trim();

	if (!uri) {
		throw new Error(
			`[database] ${variable} is not set (NODE_ENV=${process.env.NODE_ENV || 'not set'}). ` +
				'Set it in .env. The app will not use another database as a fallback.',
		);
	}

	// mongodb://[user:pass@]host1[:port][,host2...]/dbname?options   (also mongodb+srv://)
	const match = uri.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)\/?([^?]*)/i);
	if (!match) {
		throw new Error(`[database] ${variable} is not a valid MongoDB connection string.`);
	}
	const hosts = match[1].split(',').map((h) => h.replace(/:\d+$/, '').toLowerCase());
	const dbName = decodeURIComponent(match[2] || '') || '(default)';

	if (!isProduction && hosts.some((h) => h.endsWith('mongodb.net'))) {
		throw new Error(
			`[database] ${variable} points to MongoDB Atlas (mongodb.net) but NODE_ENV is not production. ` +
				'Local runs must use the local Mongo container. Refusing to start.',
		);
	}

	return { uri, variable, mode: isProduction ? 'production' : 'development', hosts, dbName };
}
