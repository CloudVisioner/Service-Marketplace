import { Model } from 'mongoose';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { ADMIN_ROLES, blockedOrgIds } from '../../libs/account-status';

/**
 * Who may see which job (service request). One place, used by the job list, one job by ID,
 * the counters and the quote lists, so the rules cannot drift apart.
 *
 *  - ADMIN, SUPER_ADMIN, CONTENT_ADMIN: all jobs
 *  - BUYER:    only jobs of their own organization
 *  - PROVIDER: OPEN jobs, plus jobs where their organization already sent a quote. A demo provider sees only demo
 *              jobs and a real provider only real ones, so the two never mix.
 *  - anyone else (or a user that is missing or not ACTIVE): nothing
 *
 * The filter always comes from the logged-in user in the database (not from the request),
 * and callers must AND it with any search or filter the user sent, never replace it.
 */
export type ViewerKind = 'ADMIN' | 'BUYER' | 'PROVIDER' | 'NONE';

export interface Viewer {
	kind: ViewerKind;
	userId: any;
	/** Every company this user owns. The same rule as "create": whoever owns the company owns its records. */
	orgIds: any[];
	isDemo?: boolean;
}

/** Reads the role and organization fresh from the database. A token may be old. */
export async function loadViewer(userModel: Model<any>, userId: any): Promise<Viewer> {
	const none: Viewer = { kind: 'NONE', userId: null, orgIds: [] };
	if (!userId) return none;
	let id: any;
	try {
		id = shapeIntoMongoObjectId(userId);
	} catch {
		return none;
	}
	const user: any = await userModel.findById(id).select('userRole userStatus userOrganizationId isDemo').lean().exec();
	if (!user || user.userStatus !== 'ACTIVE') return none;

	const owned = await userModel.db.collection('organizations').find({ orgOwnerUserId: id }, { projection: { _id: 1 } }).toArray();
	const orgIds: any[] = owned.map((o) => o._id);
	if (user.userOrganizationId && !orgIds.some((o) => String(o) === String(user.userOrganizationId))) orgIds.push(user.userOrganizationId);
	if (ADMIN_ROLES.includes(user.userRole)) return { kind: 'ADMIN', userId: id, orgIds };
	if (user.userRole === 'BUYER') return { kind: 'BUYER', userId: id, orgIds };
	if (user.userRole === 'PROVIDER') return { kind: 'PROVIDER', userId: id, orgIds, isDemo: !!user.isDemo };
	return { kind: 'NONE', userId: id, orgIds };
}

const MATCH_NOTHING = { _id: { $in: [] } };

/** Mongo filter for the jobs this viewer may see. */
export async function jobVisibilityFilter(viewer: Viewer, quoteModel: Model<any>): Promise<Record<string, any>> {
	switch (viewer.kind) {
		case 'ADMIN':
			return {};
		case 'BUYER':
			return viewer.orgIds.length ? { reqBuyerOrgId: { $in: viewer.orgIds } } : MATCH_NOTHING;
		case 'PROVIDER': {
			// Not for providers: jobs an admin hid, and open jobs of a suspended company.
			const open = {
				reqStatus: 'OPEN',
				isHidden: { $ne: true },
				reqBuyerOrgId: { $nin: await blockedOrgIds(quoteModel.db) },
				isDemo: viewer.isDemo ? true : { $ne: true },
			};
			if (!viewer.orgIds.length) return open;
			const quotedJobIds = await quoteModel.distinct('quoteServiceReqId', {
				quoteProviderOrgId: { $in: viewer.orgIds },
				quoteStatus: { $ne: 'DELETED' },
			});
			return { $or: [open, { _id: { $in: quotedJobIds }, isHidden: { $ne: true } }] };
		}
		default:
			return MATCH_NOTHING;
	}
}

/** Joins the access filter with the user's own filters. The access filter can never be widened. */
export function withVisibility(visibility: Record<string, any>, userFilter: Record<string, any>) {
	return { $and: [visibility, userFilter] };
}

/** Which quotes on a visible job may this viewer see? Providers only their own. */
export function quoteVisibilityFilter(viewer: Viewer): Record<string, any> {
	if (viewer.kind === 'ADMIN') return {};
	if (viewer.kind === 'BUYER') return { isHidden: { $ne: true } };
	if (viewer.kind === 'PROVIDER' && viewer.orgIds.length) return { quoteProviderOrgId: { $in: viewer.orgIds } };
	return MATCH_NOTHING;
}
