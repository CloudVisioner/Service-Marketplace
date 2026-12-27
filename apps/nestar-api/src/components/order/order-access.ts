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
			return { orderBuyerOrgId: { $in: viewer.orgIds } };
		case 'PROVIDER':
			return { orderProviderOrgId: { $in: viewer.orgIds } };
		default:
			return { _id: { $in: [] } };
	}
}
