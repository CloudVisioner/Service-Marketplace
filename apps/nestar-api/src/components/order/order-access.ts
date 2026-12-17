import { Viewer } from '../service-request/service-request-access';

/**
 * Who may see an order: the buyer organization and the provider organization of that order, and admins.
 * Everyone else gets nothing (callers answer "not found"). Like jobs, always join this with the user's filters.
 */
export function orderVisibilityFilter(viewer: Viewer): Record<string, any> {
	switch (viewer.kind) {
		case 'ADMIN':
			return {};
		case 'BUYER':
			return viewer.orgId ? { orderBuyerOrgId: viewer.orgId } : { _id: { $in: [] } };
		case 'PROVIDER':
			return viewer.orgId ? { orderProviderOrgId: viewer.orgId } : { _id: { $in: [] } };
		default:
			return { _id: { $in: [] } };
	}
}
