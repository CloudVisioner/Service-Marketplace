/** Reading job requests: one request and the lists. See service-request-access.ts for who sees what. */
import { containsText } from '../../libs/search';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { ServiceRequest, ServiceRequests } from '../../libs/dto/service-request/service-request';
import { ServiceRequestInquiry } from '../../libs/dto/service-request/service-request.input';
import { Message } from '../../libs/enums/common.enum';
import { T } from '../../libs/types/common';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { jobVisibilityFilter, loadViewer, quoteVisibilityFilter, withVisibility } from './service-request-access';
import { normalizeOrganizationData } from './service-request.helpers';

@Injectable()
export class ServiceRequestQueryService {
	constructor(
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<ServiceRequest>,
		@InjectModel('User') private userModel: Model<any>,
		@InjectModel('Quote') private quoteModel: Model<any>,
	) {}

	public async getMyServiceRequests(userId: ObjectId, input: ServiceRequestInquiry): Promise<ServiceRequests> {
		const match: T = {
			reqCreatedByUserId: userId,
		};

		if (input.search.reqStatus) {
			match.reqStatus = input.search.reqStatus;
		}

		if (input.search.reqCategory) {
			match.reqCategory = input.search.reqCategory;
		}

		if (input.search.reqSubCategory) {
			match.reqSubCategory = input.search.reqSubCategory;
		}

		if (input.search.text) {
			match.$or = [
				{ reqTitle: containsText(input.search.text) },
				{ reqDescription: containsText(input.search.text) },
			];
		}

		const sort: T = { [input?.sort ?? 'createdAt']: -1 };

		const result = await this.serviceRequestModel
			.aggregate([
				{ $match: match },
				{ $sort: sort },
				{
					$facet: {
						list: [
							{ $skip: (input.page - 1) * input.limit },
							{ $limit: input.limit },
							{
								$lookup: {
									from: 'organizations',
									localField: 'reqBuyerOrgId',
									foreignField: '_id',
									as: 'reqBuyerOrgData',
								},
							},
							{
								$unwind: { path: '$reqBuyerOrgData', preserveNullAndEmptyArrays: true },
							},
							{
								$lookup: {
									from: 'users',
									localField: 'reqCreatedByUserId',
									foreignField: '_id',
									as: 'reqCreatedByUserData',
								},
							},
							{
								$unwind: { path: '$reqCreatedByUserData', preserveNullAndEmptyArrays: true },
							},
						],
						metaCounter: [{ $count: 'total' }],
					},
				},
			])
			.exec();

		if (!result.length) {
			return { list: [], metaCounter: [{ total: 0 }] };
		}

		// Normalize fields and handle null values for old records
		const normalizedResult = result[0];
		if (normalizedResult.list) {
			normalizedResult.list = normalizedResult.list.map((req: any) => {
				// Ensure reqBudgetRange can be null (GraphQL field is now nullable)
				// Old records may not have this field, so allow null
				if (req.reqBudgetRange === undefined) {
					req.reqBudgetRange = null; // Explicitly set to null for GraphQL
				}
				// Ensure reqUrgency can be null (GraphQL field is now nullable)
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
				// Normalize organization data if present
				if (req.reqBuyerOrgData) {
					req.reqBuyerOrgData = normalizeOrganizationData(req.reqBuyerOrgData);
				}
				return req;
			});
		}

		return normalizedResult;
	}

	public async getServiceRequest(userId: ObjectId | null, requestId: ObjectId): Promise<ServiceRequest> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);

		// Access rule (see service-request-access.ts). A job the user may not see looks the same as a job that
		// does not exist, so nobody can learn that it exists.
		const viewer = await loadViewer(this.userModel, userId);
		const visibility = await jobVisibilityFilter(viewer, this.quoteModel);
		const quoteFilter = quoteVisibilityFilter(viewer);

		const result = await this.serviceRequestModel
			.aggregate([
				{ $match: withVisibility(visibility, { _id: requestIdObj }) },
				{
					$lookup: {
						from: 'organizations',
						localField: 'reqBuyerOrgId',
						foreignField: '_id',
						as: 'reqBuyerOrgData',
					},
				},
				{
					$unwind: { path: '$reqBuyerOrgData', preserveNullAndEmptyArrays: true },
				},
				{
					$lookup: {
						from: 'users',
						localField: 'reqCreatedByUserId',
						foreignField: '_id',
						as: 'reqCreatedByUserData',
					},
				},
				{
					$unwind: { path: '$reqCreatedByUserData', preserveNullAndEmptyArrays: true },
				},
				{
					$lookup: {
						from: 'quotes',
						localField: '_id',
						foreignField: 'quoteServiceReqId',
						as: 'quotes',
						pipeline: [
							{ $match: quoteFilter },
							{
								$lookup: {
									from: 'organizations',
									localField: 'quoteProviderOrgId',
									foreignField: '_id',
									as: 'quoteProviderOrgData',
								},
							},
							{
								$unwind: { path: '$quoteProviderOrgData', preserveNullAndEmptyArrays: true },
							},
							{
								$lookup: {
									from: 'users',
									localField: 'quoteCreatedByUserId',
									foreignField: '_id',
									as: 'quoteCreatedByUserData',
								},
							},
							{
								$unwind: { path: '$quoteCreatedByUserData', preserveNullAndEmptyArrays: true },
							},
							{ $sort: { createdAt: -1 } },
						],
					},
				},
			])
			.exec();

		if (!result.length) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}

		// Normalize fields and handle null values for old records
		const serviceRequest = result[0];
		// Ensure reqBudgetRange can be null (GraphQL field is now nullable)
		// Old records may not have this field, so allow null
		if (serviceRequest.reqBudgetRange === undefined) {
			serviceRequest.reqBudgetRange = null; // Explicitly set to null for GraphQL
		}
		// Ensure reqUrgency can be null (GraphQL field is now nullable)
		// Old records may not have this field, so allow null
		if (serviceRequest.reqUrgency === undefined) {
			serviceRequest.reqUrgency = null; // Explicitly set to null for GraphQL
		}
		// Ensure numeric fields can be null (GraphQL fields are now nullable)
		if (serviceRequest.reqNewQuotesCount === undefined) {
			serviceRequest.reqNewQuotesCount = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqTotalLikes === undefined) {
			serviceRequest.reqTotalLikes = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqTotalViews === undefined) {
			serviceRequest.reqTotalViews = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqTotalQuotes === undefined) {
			serviceRequest.reqTotalQuotes = null; // Explicitly set to null for GraphQL
		}
		// Ensure array fields can be null (GraphQL fields are now nullable)
		if (serviceRequest.reqSkillsNeeded === undefined) {
			serviceRequest.reqSkillsNeeded = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqAttachments === undefined) {
			serviceRequest.reqAttachments = null; // Explicitly set to null for GraphQL
		}
		// Ensure core fields can be null (GraphQL fields are now nullable for old records)
		if (serviceRequest.reqTitle === undefined) {
			serviceRequest.reqTitle = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqDescription === undefined) {
			serviceRequest.reqDescription = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqCategory === undefined) {
			serviceRequest.reqCategory = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqBuyerOrgId === undefined) {
			serviceRequest.reqBuyerOrgId = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqStatus === undefined) {
			serviceRequest.reqStatus = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqDeadline === undefined) {
			serviceRequest.reqDeadline = null; // Explicitly set to null for GraphQL
		}
		if (serviceRequest.reqCreatedByUserId === undefined) {
			serviceRequest.reqCreatedByUserId = null; // Explicitly set to null for GraphQL
		}
		// Normalize organization data if present
		if (serviceRequest.reqBuyerOrgData) {
			serviceRequest.reqBuyerOrgData = normalizeOrganizationData(serviceRequest.reqBuyerOrgData);
		}

		return serviceRequest;
	}

	public async getAllServiceRequests(
		userId: ObjectId | null,
		input: ServiceRequestInquiry,
		createdAt?: { $gte?: Date; $lte?: Date },
	): Promise<ServiceRequests> {
		const match: T = {};
		if (createdAt) match.createdAt = createdAt;
		const viewer = await loadViewer(this.userModel, userId);
		const visibility = await jobVisibilityFilter(viewer, this.quoteModel);

		if (input.search.reqStatus) {
			match.reqStatus = input.search.reqStatus;
		}

		if (input.search.reqBuyerOrgId) {
			match.reqBuyerOrgId = shapeIntoMongoObjectId(input.search.reqBuyerOrgId);
		}

		if (input.search.reqCategory) {
			match.reqCategory = input.search.reqCategory;
		}

		if (input.search.reqSubCategory) {
			match.reqSubCategory = input.search.reqSubCategory;
		}

		if (input.search.text) {
			match.$or = [
				{ reqTitle: { $regex: input.search.text, $options: 'i' } },
				{ reqDescription: { $regex: input.search.text, $options: 'i' } },
			];
		}

		const sort: T = { [input?.sort ?? 'createdAt']: -1 };

		const result = await this.serviceRequestModel
			.aggregate([
				{ $match: withVisibility(visibility, match) },
				{ $sort: sort },
				{
					$facet: {
						list: [
							{ $skip: (input.page - 1) * input.limit },
							{ $limit: input.limit },
							{
								$lookup: {
									from: 'organizations',
									localField: 'reqBuyerOrgId',
									foreignField: '_id',
									as: 'reqBuyerOrgData',
								},
							},
							{
								$unwind: { path: '$reqBuyerOrgData', preserveNullAndEmptyArrays: true },
							},
							{
								$lookup: {
									from: 'users',
									localField: 'reqCreatedByUserId',
									foreignField: '_id',
									as: 'reqCreatedByUserData',
								},
							},
							{
								$unwind: { path: '$reqCreatedByUserData', preserveNullAndEmptyArrays: true },
							},
						],
						metaCounter: [{ $count: 'total' }],
					},
				},
			])
			.exec();

		if (!result.length) {
			return { list: [], metaCounter: [{ total: 0 }] };
		}

		// Normalize fields and handle null values for old records
		const normalizedResult = result[0];
		if (normalizedResult.list) {
			normalizedResult.list = normalizedResult.list.map((req: any) => {
				// Ensure reqBudgetRange can be null (GraphQL field is now nullable)
				// Old records may not have this field, so allow null
				if (req.reqBudgetRange === undefined) {
					req.reqBudgetRange = null; // Explicitly set to null for GraphQL
				}
				// Ensure reqUrgency can be null (GraphQL field is now nullable)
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
				// Normalize organization data if present
				if (req.reqBuyerOrgData) {
					req.reqBuyerOrgData = normalizeOrganizationData(req.reqBuyerOrgData);
				}
				return req;
			});
		}

		return normalizedResult;
	}
}
