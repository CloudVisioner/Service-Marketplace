/**
 * Suspended people and companies. One place, so login, posting, quoting and chat follow the same rule.
 * A suspended user cannot use their token at all. Owning a suspended company counts the same.
 */
export const MSG_SUSPENDED = 'Your account is suspended. Contact support.';
export const MSG_COMPANY_UNAVAILABLE = 'This company is not available right now.';

export const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'CONTENT_ADMIN'];
const BLOCKED_ORG = ['SUSPENDED', 'BLOCKED'];

/** `db` is the mongoose connection (model.db). Raw reads: the answer must not depend on a demo sandbox filter. */
export async function isAccountSuspended(db: any, user: any): Promise<boolean> {
	if (user.userStatus && user.userStatus !== 'ACTIVE') return true;
	// An admin is never locked out because of a company record.
	if (ADMIN_ROLES.includes(user.userRole)) return false;
	const owns: any[] = [{ orgOwnerUserId: user._id }];
	if (user.userOrganizationId) owns.push({ _id: user.userOrganizationId });
	return !!(await db.collection('organizations').findOne({ $and: [{ $or: owns }, { orgStatus: { $in: BLOCKED_ORG } }] }, { projection: { _id: 1 } }));
}

/** Companies nobody may trade with: suspended themselves, or their owner is not ACTIVE. */
export async function blockedOrgIds(db: any): Promise<any[]> {
	const off: any[] = await db.collection('users').find({ userStatus: { $nin: ['ACTIVE', null] } }, { projection: { _id: 1 } }).toArray();
	const orgs: any[] = await db
		.collection('organizations')
		.find({ $or: [{ orgStatus: { $in: BLOCKED_ORG } }, { orgOwnerUserId: { $in: off.map((u) => u._id) } }] }, { projection: { _id: 1 } })
		.toArray();
	return orgs.map((o) => o._id);
}

export async function isOrgBlocked(db: any, orgId: any): Promise<boolean> {
	return (await blockedOrgIds(db)).some((id) => String(id) === String(orgId));
}
