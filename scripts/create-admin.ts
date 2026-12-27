/**
 * Creates the first admin. The email and password are typed at run time: never in code, git or the command line.
 *
 *   local:      npm run create-admin
 *   production: node dist/seed/scripts/create-admin.js      (see deploy/README-server.md)
 *
 * Refuses when an admin already exists, unless --force is given.
 */
import * as readline from 'readline';
import mongoose from 'mongoose';
import { getMongoConfig } from '../apps/nestar-api/src/database/mongo-config';
import { createAdmin, hasAdmin } from '../apps/nestar-api/src/libs/create-admin';
import UserSchema from '../apps/nestar-api/src/schemas/User.model';

/** Asks one question per line. A hidden answer is not printed while typing. */
function prompts() {
	let hidden = false;
	const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
	const write = (rl as any)._writeToOutput?.bind(rl);
	(rl as any)._writeToOutput = (text: string) => (hidden ? undefined : write?.(text));
	const lines = rl[Symbol.asyncIterator]();
	return {
		async ask(question: string, secret = false): Promise<string> {
			process.stdout.write(question);
			hidden = secret;
			const { value } = await lines.next();
			hidden = false;
			if (secret) process.stdout.write('\n');
			return value ?? '';
		},
		close: () => rl.close(),
	};
}

async function main() {
	const args = process.argv.slice(2);
	const unknown = args.filter((a) => a !== '--force');
	if (unknown.length) throw new Error(`Unknown option: ${unknown.join(' ')}`);
	const force = args.includes('--force');

	const config = getMongoConfig();
	await mongoose.connect(config.uri, { autoIndex: false });
	console.log(`[create-admin] Database "${config.dbName}" (${config.mode})`);
	const users = mongoose.model('User', UserSchema);
	// Said before any question, so nobody types a password for nothing.
	if (!force && (await hasAdmin(users))) throw new Error('An admin already exists. Run again with --force to add another one.');

	const io = prompts();
	const email = await io.ask('Admin email: ');
	const password = await io.ask('Password (hidden): ', true);
	const again = await io.ask('Repeat the password: ', true);
	io.close();
	if (password !== again) throw new Error('The two passwords are not the same.');

	await createAdmin(users, email, password, force);
	console.log(`[create-admin] Admin created: ${email.trim()}. Sign in at /admin/login.`);
	await mongoose.disconnect();
}

main().catch(async (err) => {
	console.error(`[create-admin] ${err?.message || err}`);
	await mongoose.disconnect().catch(() => undefined);
	process.exit(1);
});
