import * as bcrypt from 'bcryptjs';
import { Model } from 'mongoose';
import { ADMIN_ROLES } from './account-status';

export const MIN_ADMIN_PASSWORD = 10;

/** True when somebody can already administer the site. */
export const hasAdmin = async (userModel: Model<any>) => !!(await userModel.exists({ userRole: { $in: ADMIN_ROLES } }));

/** Creates an admin account. Refuses when one exists, unless forced. Used by scripts/create-admin.ts. */
export async function createAdmin(userModel: Model<any>, email: string, password: string, force = false) {
	const userEmail = email.trim();
	if (!force && (await hasAdmin(userModel))) throw new Error('An admin already exists. Run again with --force to add another one.');
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail)) throw new Error('That is not an email address.');
	if (password.length < MIN_ADMIN_PASSWORD) throw new Error(`The password needs at least ${MIN_ADMIN_PASSWORD} characters.`);
	// An existing account is never changed: its password stays its owner's.
	if (await userModel.exists({ userEmail })) throw new Error('This email is already used by another account.');

	const base = userEmail.split('@')[0].replace(/^(demo|showcase)-/i, '') || 'admin';
	let userNick = base;
	for (let n = 2; await userModel.exists({ userNick }); n++) userNick = `${base}${n}`;

	return userModel.create({
		userNick,
		userEmail,
		userPassword: await bcrypt.hash(password, await bcrypt.genSalt()),
		userRole: 'ADMIN',
		userStatus: 'ACTIVE',
		userAuthType: 'EMAIL',
	});
}
