import { currentSandbox } from '../demo/sandbox-context';

/** Who may rate a company. One place, so the profile page, the order buttons and the rating itself agree. */

/** Inside a demo sandbox any demo company can be rated at once (the rating is deleted with the sandbox). */
export const freeToRate = (org: any): boolean => !!org?.isDemo && !!currentSandbox();

const ownOrgIds = async (db: any, userId: any): Promise<any[]> =>
	(await db.collection('organizations').find({ orgOwnerUserId: userId }, { projection: { _id: 1 } }).toArray()).map((o: any) => o._id);

/** The newest completed order this user's company bought from the provider: what a review is about. */
export async function finishedOrderWith(db: any, userId: any, providerOrgId: any): Promise<any> {
	return db
		.collection('orders')
		.findOne({ orderProviderOrgId: providerOrgId, orderBuyerOrgId: { $in: await ownOrgIds(db, userId) }, orderStatus: 'COMPLETED' }, { sort: { createdAt: -1 } });
}

/** Sets `canRate` on each order: the user bought it, it is completed, and they have not rated that provider yet. */
export async function markUnrated(db: any, userId: any, orders: any[]): Promise<void> {
	const mine = (await ownOrgIds(db, userId)).map(String);
	const rated = (await db.collection('ratings').find({ userId, orgId: { $in: orders.map((o) => o.orderProviderOrgId) } }, { projection: { orgId: 1 } }).toArray()).map((r: any) => String(r.orgId));
	for (const o of orders) {
		o.canRate = o.orderStatus === 'COMPLETED' && mine.includes(String(o.orderBuyerOrgId)) && !rated.includes(String(o.orderProviderOrgId));
	}
}
