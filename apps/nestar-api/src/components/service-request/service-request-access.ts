import { Model } from 'mongoose';
import { shapeIntoMongoObjectId } from '../../libs/config';

/**
 * Who may see which job (service request). One place, used by the job list, one job by ID,
 * the counters and the quote lists, so the rules cannot drift apart.
 *
 *  - ADMIN, SUPER_ADMIN, CONTENT_ADMIN: all jobs
 *  - BUYER:    only jobs of their own organization
 *  - PROVIDER: OPEN jobs, plus jobs where their organization already sent a quote
 *  - anyone else (or a user that is missing or not ACTIVE): nothing
 *
 * The filter always comes from the logged-in user in the database (not from the request),
 * and callers must AND it with any search or filter the user sent, never replace it.
 */
const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'CONTENT_ADMIN'];

export type ViewerKind = 'ADMIN' | 'BUYER' | 'PROVIDER' | 'NONE';

export interface Viewer {
	kind: ViewerKind;
	userId: any;
	orgId: any | null;
}

/** Reads the role and organization fresh from the database. A token may be old. */
export async function loadViewer(userModel: Model<any>, userId: any): Promise<Viewer> {
	const none: Viewer = { kind: 'NONE', userId: null, orgId: null };
	if (!userId) return none;
	let id: any;
	try {
		id = shapeIntoMongoObjectId(userId);
	} catch {
		return none;
	}
	const user: any = await userModel.findById(id).select('userRole userStatus userOrganizationId').lean().exec();
	if (!user || user.userStatus !== 'ACTIVE') return none;

	const orgId = user.userOrganizationId || null;
	if (ADMIN_ROLES.includes(user.userRole)) return { kind: 'ADMIN', userId: id, orgId };
	if (user.userRole === 'BUYER') return { kind: 'BUYER', userId: id, orgId };
	if (user.userRole === 'PROVIDER') return { kind: 'PROVIDER', userId: id, orgId };
	return { kind: 'NONE', userId: id, orgId };
}

const MATCH_NOTHING = { _id: { $in: [] } };

/** Mongo filter for the jobs this viewer may see. */
export async function jobVisibilityFilter(viewer: Viewer, quoteModel: Model<any>): Promise<Record<string, any>> {
	switch (viewer.kind) {
		case 'ADMIN':
			return {};
		case 'BUYER':
			return viewer.orgId ? { reqBuyerOrgId: viewer.orgId } : MATCH_NOTHING;
		case 'PROVIDER': {
			if (!viewer.orgId) return { reqStatus: 'OPEN' };
			const quotedJobIds = await quoteModel.distinct('quoteServiceReqId', {
				quoteProviderOrgId: viewer.orgId,
				quoteStatus: { $ne: 'DELETED' },
			});
			return { $or: [{ reqStatus: 'OPEN' }, { _id: { $in: quotedJobIds } }] };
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
	if (viewer.kind === 'ADMIN' || viewer.kind === 'BUYER') return {};
	if (viewer.kind === 'PROVIDER' && viewer.orgId) return { quoteProviderOrgId: viewer.orgId };
	return MATCH_NOTHING;
}
