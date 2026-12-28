/** The buyer's own request list and dashboard numbers. */
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { BuyerServiceRequests, ServiceRequest, ServiceRequestMeta } from '../../libs/dto/service-request/service-request';
import { BuyerServiceRequestFilterInput } from '../../libs/dto/service-request/service-request.input';
import { ServiceRequestStatus } from '../../libs/enums/service-request.enum';
import { T } from '../../libs/types/common';
import { shapeIntoMongoObjectId } from '../../libs/config';

@Injectable()
export class BuyerServiceRequestService {
	constructor(
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<ServiceRequest>,
	) {}

	// =========================================================================
	// BUYER-SPECIFIC SERVICE REQUEST APIs
	// =========================================================================

	/**
	 * Get buyer's service requests with per-status meta counters.
	 * Supports filtering by status, category, search term, sorting, and pagination.
	 */
	public async getBuyerServiceRequests(
		userId: ObjectId,
		input: BuyerServiceRequestFilterInput,
	): Promise<BuyerServiceRequests> {
		const userIdObj = shapeIntoMongoObjectId(userId);
		const page = input.page || 1;
		const limit = input.limit || 10;
		const skip = (page - 1) * limit;

		// Build match filter for the list query
		const match: T = { reqCreatedByUserId: userIdObj };
		if (input.status) match.reqStatus = input.status;
		if (input.category) match.reqCategory = input.category;
		if (input.search) {
			match.$or = [
				{ reqTitle: { $regex: input.search, $options: 'i' } },
				{ reqDescription: { $regex: input.search, $options: 'i' } },
			];
		}

		// Build sort
		const sortField = input.sortBy || 'createdAt';
		const sortDir = input.sortOrder === 'asc' ? 1 : -1;
		const sort: T = { [sortField]: sortDir };

		// Run two aggregations in parallel:
		// 1) Paginated list + total count for current filter
		// 2) Per-status counts (always unfiltered by status for the meta)
		const [listResult, metaResult] = await Promise.all([
			this.serviceRequestModel
				.aggregate([
					{ $match: match },
					{ $sort: sort },
					{
						$facet: {
							list: [
								{ $skip: skip },
								{ $limit: limit },
								{
									$lookup: {
										from: 'organizations',
										localField: 'reqBuyerOrgId',
										foreignField: '_id',
										as: 'reqBuyerOrgData',
									},
								},
								{ $unwind: { path: '$reqBuyerOrgData', preserveNullAndEmptyArrays: true } },
								{
									$lookup: {
										from: 'users',
										localField: 'reqCreatedByUserId',
										foreignField: '_id',
										as: 'reqCreatedByUserData',
									},
								},
								{ $unwind: { path: '$reqCreatedByUserData', preserveNullAndEmptyArrays: true } },
							],
							total: [{ $count: 'count' }],
						},
					},
				])
				.exec(),
			// Per-status counts (unfiltered by status/category/search — shows all of the user's requests)
			this.serviceRequestModel
				.aggregate([
					{ $match: { reqCreatedByUserId: userIdObj } },
					{
						$group: {
							_id: '$reqStatus',
							count: { $sum: 1 },
						},
					},
				])
				.exec(),
		]);

		// Parse list and normalize fields
		const list = listResult.length ? listResult[0].list : [];

		// Normalize fields and handle null values for old records
		const normalizedList = list.map((req: any) => {
			// Ensure reqBudgetRange can be null (GraphQL field is now nullable)
			// Old records may not have this field, so allow null
			if (req.reqBudgetRange === undefined) {
				req.reqBudgetRange = null; // Explicitly set to null for GraphQL
			}
			// Ensure reqUrgency can be null (GraphQL field is now nullable)
			// Old records may not have this field, so allow null
			if (req.reqUrgency === undefined) {
				req.reqUrgency = null; // Explicitly set to null for GraphQL
			}
			// Ensure numeric fields can be null (GraphQL fields are now nullable)
			if (req.reqNewQuotesCount === undefined) {
				req.reqNewQuotesCount = null; // Explicitly set to null for GraphQL
			}
			if (req.reqTotalLikes === undefined) {
				req.reqTotalLikes = null; // Explicitly set to null for GraphQL
			}
			if (req.reqTotalViews === undefined) {
				req.reqTotalViews = null; // Explicitly set to null for GraphQL
			}
			if (req.reqTotalQuotes === undefined) {
				req.reqTotalQuotes = null; // Explicitly set to null for GraphQL
			}
			// Ensure array fields can be null (GraphQL fields are now nullable)
			if (req.reqSkillsNeeded === undefined) {
				req.reqSkillsNeeded = null; // Explicitly set to null for GraphQL
			}
			if (req.reqAttachments === undefined) {
				req.reqAttachments = null; // Explicitly set to null for GraphQL
			}
			// Ensure core fields can be null (GraphQL fields are now nullable for old records)
			if (req.reqTitle === undefined) {
				req.reqTitle = null; // Explicitly set to null for GraphQL
			}
			if (req.reqDescription === undefined) {
				req.reqDescription = null; // Explicitly set to null for GraphQL
			}
			if (req.reqCategory === undefined) {
				req.reqCategory = null; // Explicitly set to null for GraphQL
			}
			if (req.reqBuyerOrgId === undefined) {
				req.reqBuyerOrgId = null; // Explicitly set to null for GraphQL
			}
			if (req.reqStatus === undefined) {
				req.reqStatus = null; // Explicitly set to null for GraphQL
			}
			if (req.reqDeadline === undefined) {
				req.reqDeadline = null; // Explicitly set to null for GraphQL
			}
			if (req.reqCreatedByUserId === undefined) {
				req.reqCreatedByUserId = null; // Explicitly set to null for GraphQL
			}
			return req;
		});

		// Parse per-status counts
		const statusCounts: Record<string, number> = {};
		for (const item of metaResult) {
			statusCounts[item._id] = item.count;
		}

		const metaCounter: ServiceRequestMeta = {
			total: Object.values(statusCounts).reduce((a: number, b: number) => a + b, 0),
			open: statusCounts[ServiceRequestStatus.OPEN] || 0,
			inProgress: statusCounts[ServiceRequestStatus.ACTIVE] || 0,
			closed: statusCounts[ServiceRequestStatus.CLOSED] || 0,
			draft: statusCounts[ServiceRequestStatus.DRAFT] || 0,
			completed: statusCounts[ServiceRequestStatus.COMPLETED] || 0,
			cancelled: statusCounts[ServiceRequestStatus.CANCELLED] || 0,
		};

		return { list: normalizedList, metaCounter };
	}

	/**
	 * Get buyer dashboard statistics.
	 * Returns summary counts for active requests, quotes, orders, etc.
	 */
	public async getBuyerDashboardStats(userId: ObjectId): Promise<{
		activeRequests: number;
		totalQuotes: number;
		newQuotes: number;
		activeOrders: number;
		unreadNotifications: number;
	}> {
		const userIdObj = shapeIntoMongoObjectId(userId);

		// Count active service requests (OPEN, ACTIVE)
		const activeRequests = await this.serviceRequestModel
			.countDocuments({
				reqCreatedByUserId: userIdObj,
				reqStatus: { $in: [ServiceRequestStatus.OPEN, ServiceRequestStatus.ACTIVE] },
			})
			.exec();

		// Sum up total quotes and new quotes across all buyer's service requests
		const quotesAgg = await this.serviceRequestModel
			.aggregate([
				{ $match: { reqCreatedByUserId: userIdObj } },
				{
					$group: {
						_id: null,
						totalQuotes: { $sum: '$reqTotalQuotes' },
						newQuotes: { $sum: '$reqNewQuotesCount' },
					},
				},
			])
			.exec();

		const totalQuotes = quotesAgg.length ? quotesAgg[0].totalQuotes : 0;
		const newQuotes = quotesAgg.length ? quotesAgg[0].newQuotes : 0;

		// Count active orders (ACTIVE requests where a quote was accepted)
		const activeOrders = await this.serviceRequestModel
			.countDocuments({
				reqCreatedByUserId: userIdObj,
				reqStatus: ServiceRequestStatus.ACTIVE,
			})
			.exec();

		// Notifications count — placeholder (returns 0 until notification system is integrated)
		const unreadNotifications = 0;

		return {
			activeRequests,
			totalQuotes,
			newQuotes,
			activeOrders,
			unreadNotifications,
		};
	}
}
