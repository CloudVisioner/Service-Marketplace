/** Reading quotes. Each user gets only the quotes they are allowed to see. */
import { containsText } from '../../libs/search';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { Quote } from '../../libs/dto/quote/quote';
import { Message } from '../../libs/enums/common.enum';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { UserRole } from '../../libs/enums/user.enum';
import { jobVisibilityFilter, loadViewer, quoteVisibilityFilter } from '../service-request/service-request-access';
import { createdRange } from '../../libs/created-range';

@Injectable()
export class QuoteQueryService {
	constructor(
		@InjectModel('Quote') private quoteModel: Model<Quote>,
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<any>,
		@InjectModel('Organization') private organizationModel: Model<any>,
		@InjectModel('User') private userModel: Model<any>,
	) {}

	public async getQuotesByRequest(requestId: ObjectId, userId?: ObjectId | null): Promise<Quote[]> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);

		// Same access rule as the job itself (see service-request-access.ts). A job the user may not see
		// answers "not found". On a visible job a provider sees only their own quotes.
		const viewer = await loadViewer(this.userModel, userId);
		const visibility = await jobVisibilityFilter(viewer, this.quoteModel as any);
		const visibleJob = await this.serviceRequestModel.findOne({ $and: [visibility, { _id: requestIdObj }] }).select('_id').lean().exec();
		if (!visibleJob) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}

		const result = await this.quoteModel
			.aggregate([
				{ $match: { quoteServiceReqId: requestIdObj, ...quoteVisibilityFilter(viewer) } },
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
			])
			.exec();

		return result;
	}

	public async getQuotesByOrganization(orgId: ObjectId, userId: ObjectId, userRole: string): Promise<Quote[]> {
		const orgIdObj = shapeIntoMongoObjectId(orgId);
		const userIdObj = shapeIntoMongoObjectId(userId);

		// Verify organization exists
		const org = await this.organizationModel.findById(orgIdObj).exec();
		if (!org) {
			throw new BadRequestException('Organization not found.');
		}

		// Check access: Admin can see all, Owner can see their own org's quotes
		const orgOwnerId = shapeIntoMongoObjectId(org.orgOwnerUserId);
		const isAdmin = userRole === UserRole.ADMIN;
		const isOwner = orgOwnerId.equals(userIdObj);

		if (!isAdmin && !isOwner) {
			throw new BadRequestException('You can only view quotes for organizations you own. Access denied.');
		}

		const result = await this.quoteModel
			.aggregate([
				{ $match: { quoteProviderOrgId: orgIdObj } },
				{
					$lookup: {
						from: 'serviceRequests',
						localField: 'quoteServiceReqId',
						foreignField: '_id',
						as: 'quoteServiceReqData',
					},
				},
				{
					$unwind: { path: '$quoteServiceReqData', preserveNullAndEmptyArrays: true },
				},
				{ $sort: { createdAt: -1 } },
			])
			.exec();

		return result;
	}

	public async getProvidersQuote(requestId: ObjectId, buyerId: ObjectId): Promise<Quote[]> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);

		// The job must belong to the buyer's organization. Another buyer's job answers "not found".
		const viewer = await loadViewer(this.userModel, buyerId);
		const visibility = await jobVisibilityFilter(viewer, this.quoteModel as any);
		const serviceRequest = await this.serviceRequestModel.findOne({ $and: [visibility, { _id: requestIdObj }] }).select('_id').lean().exec();
		if (!serviceRequest) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}

		// Get all quotes for this service request with provider and user data
		const result = await this.quoteModel
			.aggregate([
				{ $match: { quoteServiceReqId: requestIdObj, ...quoteVisibilityFilter(viewer) } },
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
			])
			.exec();

		return result;
	}

	// ============================================================================
	// ADMIN METHODS
	// ============================================================================

	/**
	 * Admin: Get all quotes with pagination and filtering
	 */
	public async getAllQuotesForAdmin(input: any): Promise<any> {
		const match: any = {};

		if (input.search) {
			if (input.search.quoteStatus) {
				match.quoteStatus = input.search.quoteStatus;
			}
			if (input.search.text) {
				// By the provider company's name or the request's title.
				const db = this.quoteModel.db;
				const like = containsText(input.search.text);
				const [orgs, jobs] = await Promise.all([
					db.collection('organizations').find({ organizationName: like }, { projection: { _id: 1 } }).toArray(),
					db.collection('serviceRequests').find({ reqTitle: like }, { projection: { _id: 1 } }).toArray(),
				]);
				match.$or = [{ quoteProviderOrgId: { $in: orgs.map((o) => o._id) } }, { quoteServiceReqId: { $in: jobs.map((j) => j._id) } }];
			}
			if (input.search.amountMin || input.search.amountMax) {
				match.quoteAmount = {};
				if (input.search.amountMin) {
					match.quoteAmount.$gte = input.search.amountMin;
				}
				if (input.search.amountMax) {
					match.quoteAmount.$lte = input.search.amountMax;
				}
			}
			const createdAt = createdRange(input.search);
			if (createdAt) match.createdAt = createdAt;
		}

		const result = await this.quoteModel
			.aggregate([
				{ $match: match },
				{ $sort: { createdAt: -1 } },
				{
					$facet: {
						list: [
							{ $skip: (input.page - 1) * input.limit },
							{ $limit: input.limit },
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
						],
						metaCounter: [{ $count: 'total' }],
					},
				},
			])
			.exec();

		if (!result.length) {
			return { list: [], metaCounter: [{ total: 0 }] };
		}

		return result[0];
	}

	/**
	 * Admin: Get quote by ID
	 */
	public async getQuoteByIdForAdmin(quoteId: string): Promise<Quote> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);
		const quote = await this.quoteModel.findById(quoteIdObj).exec();

		if (!quote) {
			throw new BadRequestException('Quote not found.');
		}

		return quote;
	}
}
