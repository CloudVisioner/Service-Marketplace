/** The public marketplace: provider search, provider page and ratings. */
import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { blockedOrgIds } from '../../libs/account-status';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { Organization, Organizations } from '../../libs/dto/organization/organization';
import { ProviderCategoryInput, ProviderSortInput } from '../../libs/dto/organization/organization.input';
import { Message } from '../../libs/enums/common.enum';
import { T } from '../../libs/types/common';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { OrganizationStatus } from '../../libs/enums/organization.enum';
import { currentSandbox } from '../../demo/sandbox-context';
import { finishedOrderWith, freeToRate } from '../../libs/rating-access';
import { normalizeOrganizationFields, isSharedForSandbox } from './organization.helpers';

@Injectable()
export class OrganizationMarketService {
	constructor(
		@InjectModel('Organization') private organizationModel: Model<Organization>,
		@InjectModel('Rating') private ratingModel: Model<any>,
	) {}

	// 1. Get Providers By Category
	public async getProvidersByCategory(input: ProviderCategoryInput): Promise<Organizations> {
		const page = input.page || 1;
		const limit = input.limit || 10;
		const skip = (page - 1) * limit;

		const match: T = {
			_id: { $nin: await blockedOrgIds(this.organizationModel.db) }, // suspended company or owner
			orgType: 'SERVICE_PROVIDER',
			orgStatus: OrganizationStatus.ACTIVE,
			categoryId: input.categoryId,
			deletedAt: null,
		};

		if (input.subCategory) {
			match.subCategory = input.subCategory;
		}

		if (input.location) {
			match.$or = [
				{ orgCountry: { $regex: input.location, $options: 'i' } },
				{ orgCity: { $regex: input.location, $options: 'i' } },
				{ organizationLocation: { $regex: input.location, $options: 'i' } },
			];
		}

		if (input.minBudget !== undefined || input.maxBudget !== undefined) {
			match.organizationHourlyRate = {};
			if (input.minBudget !== undefined) {
				match.organizationHourlyRate.$gte = input.minBudget;
			}
			if (input.maxBudget !== undefined) {
				match.organizationHourlyRate.$lte = input.maxBudget;
			}
		}

		const result = await this.organizationModel.aggregate([
			{ $match: match },
			{
				$facet: {
					list: [
						{ $sort: { orgAverageRating: -1, orgTotalProjects: -1 } },
						{ $skip: skip },
						{ $limit: limit },
						{
							$lookup: {
								from: 'users',
								localField: 'orgOwnerUserId',
								foreignField: '_id',
								as: 'orgOwnerData',
							},
						},
						{
							$unwind: { path: '$orgOwnerData', preserveNullAndEmptyArrays: true },
						},
					],
					metaCounter: [{ $count: 'total' }],
				},
			},
		]).exec();

		if (!result.length) {
			return { list: [], metaCounter: [{ total: 0 }] };
		}

		const organizations = result[0];
		// Normalize subCategory for each organization in the list
		if (organizations.list) {
			organizations.list = organizations.list.map((org: any) => normalizeOrganizationFields(org));
		}

		return organizations;
	}

	// 2. Get Provider Detail
	public async getProviderDetail(orgId: ObjectId, userId?: ObjectId | null): Promise<Organization> {
		const orgIdObj = shapeIntoMongoObjectId(orgId);

		const result = await this.organizationModel
			.aggregate([
				{ $match: { _id: { $eq: orgIdObj, $nin: await blockedOrgIds(this.organizationModel.db) }, orgType: 'SERVICE_PROVIDER', orgStatus: OrganizationStatus.ACTIVE } },
				{
					$lookup: {
						from: 'users',
						localField: 'orgOwnerUserId',
						foreignField: '_id',
						as: 'orgOwnerData',
					},
				},
				{
					$unwind: { path: '$orgOwnerData', preserveNullAndEmptyArrays: true },
				},
			])
			.exec();

		if (!result.length) {
			throw new BadRequestException('Provider not found.');
		}

		const org = result[0];

		// Only show contact info (email, phone) if user is logged in
		if (!userId) {
			org.organizationEmail = null;
			org.organizationPhoneNumber = null;
			org.myRating = null;
			org.canRate = false;
		} else {
			// Get user's rating for this organization
			const userRating = await this.ratingModel.findOne({
				userId: shapeIntoMongoObjectId(userId),
				orgId: orgIdObj,
			}).exec();
			org.myRating = userRating ? userRating.rating : null;
			org.myComment = userRating?.comment || null;
			// The same rules as rateOrganization, so the page offers stars only when saving will work.
			org.canRate =
				!(org.isDemo && !currentSandbox()) &&
				String(org.orgOwnerUserId) !== String(userId) &&
				!userRating?.isHidden &&
				(freeToRate(org) || !!(await finishedOrderWith(this.ratingModel.db, shapeIntoMongoObjectId(userId), orgIdObj)));
		}

		org.orgReviews = await this.getReviews(orgIdObj);

		// Normalize subCategory to array
		return normalizeOrganizationFields(isSharedForSandbox(org) ? await this.withSandboxRatings(org) : org);
	}

	/** Newest written reviews that belong to an order. Shows the reviewer's company name, never the person. */
	private async getReviews(orgId: any): Promise<any[]> {
		return this.ratingModel
			.aggregate([
				{ $match: { orgId, isHidden: { $ne: true }, comment: { $exists: true, $ne: '' } } },
				// A review belongs to an order. Only a demo sandbox's own reviews may be without one.
				{ $match: { $or: [{ orderId: { $exists: true } }, ...(currentSandbox() ? [{ demoSandboxId: currentSandbox() }] : [])] } },
				{ $sort: { createdAt: -1 } },
				{ $limit: 10 },
				{ $lookup: { from: 'orders', localField: 'orderId', foreignField: '_id', as: 'order' } },
				{ $unwind: { path: '$order', preserveNullAndEmptyArrays: true } },
				{ $match: { $or: [{ orderId: { $exists: false } }, { 'order.orderStatus': 'COMPLETED' }] } },
				// The reviewer's company: from the order, or without one the company the reviewer owns.
				{ $lookup: { from: 'organizations', localField: 'userId', foreignField: 'orgOwnerUserId', as: 'own' } },
				{ $lookup: { from: 'organizations', localField: 'order.orderBuyerOrgId', foreignField: '_id', as: 'buyer' } },
				{ $lookup: { from: 'serviceRequests', localField: 'order.orderServiceReqId', foreignField: '_id', as: 'job' } },
				{
					$project: {
						_id: 0,
						rating: 1,
						comment: 1,
						createdAt: 1,
						authorName: { $ifNull: [{ $first: '$buyer.organizationName' }, { $first: '$own.organizationName' }] },
						projectTitle: { $first: '$job.reqTitle' },
					},
				},
			])
			.exec();
	}

	// 3. Get Providers Sorted
	public async getProvidersSorted(input: ProviderSortInput): Promise<Organizations> {
		const page = input.page || 1;
		const limit = input.limit || 10;
		const skip = (page - 1) * limit;

		const match: T = {
			_id: { $nin: await blockedOrgIds(this.organizationModel.db) }, // suspended company or owner
			orgType: 'SERVICE_PROVIDER',
			orgStatus: OrganizationStatus.ACTIVE,
			deletedAt: null,
		};

		if (input.categoryId) {
			match.categoryId = input.categoryId;
		}

		if (input.subCategory) {
			match.subCategory = input.subCategory;
		}
		if (input.subCategories && input.subCategories.length > 0) {
			match.subCategory = { $in: input.subCategories };
		}

		// Conditions that each need an "$or" go into one "$and" list, so they do not overwrite each other.
		const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const and: T[] = [];

		if (input.location) {
			const loc = escapeRegex(input.location.trim());
			and.push({
				$or: [
					{ orgCountry: { $regex: loc, $options: 'i' } },
					{ orgCity: { $regex: loc, $options: 'i' } },
					{ organizationLocation: { $regex: loc, $options: 'i' } },
				],
			});
		}

		// Search: every word must appear in the name, title, description or skills (partial words ok, any case)
		const words = (input.searchQuery || '').trim().split(/\s+/).filter(Boolean).slice(0, 8);
		for (const word of words) {
			const rx = { $regex: escapeRegex(word), $options: 'i' };
			and.push({
				$or: [{ organizationName: rx }, { serviceTitle: rx }, { organizationDescription: rx }, { orgSkills: rx }],
			});
		}
		if (and.length > 0) {
			match.$and = and;
		}

		if (input.minBudget !== undefined || input.maxBudget !== undefined) {
			match.organizationHourlyRate = {};
			if (input.minBudget !== undefined) {
				match.organizationHourlyRate.$gte = input.minBudget;
			}
			if (input.maxBudget !== undefined) {
				match.organizationHourlyRate.$lte = input.maxBudget;
			}
			// "price on request" (rate 0 or missing) never counts as cheap
			match.organizationHourlyRate.$gt = 0;
		}

		// Sort order (_id last, so pages never repeat or skip a provider)
		let sortOrder: T = {};
		switch (input.sortBy) {
			case 'createdAt':
				sortOrder = { createdAt: -1, _id: 1 };
				break;
			case 'organizationHourlyRate':
			case 'startingRate':
				sortOrder = { rateSort: 1, _id: 1 }; // providers without a price go last
				break;
			case 'orgAverageRating':
			case 'rating':
				sortOrder = { orgAverageRating: -1, reviewsCount: -1, _id: 1 };
				break;
			case 'projects':
				sortOrder = { orgTotalProjects: -1, _id: 1 };
				break;
			case 'responseTime':
				sortOrder = { orgResponseTimeAvg: 1, _id: 1 };
				break;
			default:
				sortOrder = { orgAverageRating: -1, _id: 1 };
		}

		const result = await this.organizationModel.aggregate([
			{ $match: match },
			{
				$addFields: {
					rateSort: { $cond: [{ $gt: ['$organizationHourlyRate', 0] }, '$organizationHourlyRate', 1e12] },
				},
			},
			{
				$facet: {
					list: [
						{ $sort: sortOrder },
						{ $skip: skip },
						{ $limit: limit },
						{
							$lookup: {
								from: 'users',
								localField: 'orgOwnerUserId',
								foreignField: '_id',
								as: 'orgOwnerData',
							},
						},
						{
							$unwind: { path: '$orgOwnerData', preserveNullAndEmptyArrays: true },
						},
					],
					metaCounter: [{ $count: 'total' }],
				},
			},
		]).exec();

		if (!result.length) {
			return { list: [], metaCounter: [{ total: 0 }] };
		}

		const organizations = result[0];
		// Normalize subCategory for each organization in the list
		if (organizations.list) {
			organizations.list = organizations.list.map((org: any) => normalizeOrganizationFields(org));
		}

		return organizations;
	}

	/**
	 * Rate an organization (toggle-based).
	 * - If user hasn't rated: Add new rating
	 * - If user rated with same value: Remove rating (toggle off)
	 * - If user rated with different value: Update rating
	 * Updates totalRatingValue, reviewCount, and recalculates averageRating.
	 */
	/** Adds this sandbox's own reviews to a shared demo company's stored totals. */
	private async withSandboxRatings<T extends Record<string, any>>(org: T): Promise<T> {
		const own: any[] = await this.ratingModel.find({ orgId: org._id, demoSandboxId: currentSandbox(), isHidden: { $ne: true } }).lean().exec();
		if (!own.length) return org;
		const reviewsCount = (org.reviewsCount || 0) + own.length;
		const totalRatingValue = (org.totalRatingValue || 0) + own.reduce((sum, r) => sum + r.rating, 0);
		return { ...org, reviewsCount, totalRatingValue, orgAverageRating: Math.round((totalRatingValue / reviewsCount) * 10) / 10 };
	}

	/**
	 * A buyer rates a company (1 to 5) only after a completed order with it, never their own company.
	 * Sending the same stars again without a text removes the rating.
	 */
	public async rateOrganization(userId: ObjectId, orgId: string, rating: number, comment?: string): Promise<Organization> {
		const userIdObj = shapeIntoMongoObjectId(userId);
		const orgIdObj = shapeIntoMongoObjectId(orgId);

		// Validate rating is between 1 and 5
		if (rating < 1 || rating > 5) {
			throw new BadRequestException('Rating must be between 1 and 5.');
		}

		// Find the organization
		const org = await this.organizationModel.findById(orgIdObj).exec();
		if (!org) {
			throw new BadRequestException('Organization not found.');
		}
		// Demo companies can be reviewed only from inside a sandbox.
		if ((org as any).isDemo && !currentSandbox()) throw new BadRequestException('Demo companies cannot be rated.');
		if (String(org.orgOwnerUserId) === String(userIdObj)) throw new BadRequestException('You cannot rate your own company.');
		const finished = await finishedOrderWith(this.ratingModel.db, userIdObj, orgIdObj);
		if (!finished && !freeToRate(org)) throw new BadRequestException('You can rate a company after a completed order with it.');

		try {
			// Check if user already rated this organization
			const existingRating = await this.ratingModel.findOne({
				userId: userIdObj,
				orgId: orgIdObj,
			}).exec();

			// Get current organization values
			const currentTotalRatingValue = org.totalRatingValue || 0;
			const currentReviewCount = org.reviewsCount || 0;

			let newTotalRatingValue: number;
			let newReviewCount: number;
			let newAverageRating: number;

			if (existingRating?.isHidden) throw new BadRequestException('This review was hidden by an admin and cannot be changed.');

			if (existingRating) {
				// User already rated
				// Stars alone, the same as before = remove. With a text it is a review being saved, never removed.
				if (existingRating.rating === rating && comment === undefined) {
					// Same rating = toggle off (remove rating)
					newTotalRatingValue = currentTotalRatingValue - existingRating.rating;
					newReviewCount = currentReviewCount - 1;
					
					// Delete the rating
					await this.ratingModel.findByIdAndDelete(existingRating._id).exec();
				} else {
					// Different rating = update rating
					newTotalRatingValue = currentTotalRatingValue - existingRating.rating + rating;
					newReviewCount = currentReviewCount; // Count stays the same
					
					// Update the rating
					existingRating.rating = rating;
					if (comment !== undefined) existingRating.comment = comment.trim();
					existingRating.orderId = finished?._id;
					await existingRating.save();
				}
			} else {
				// User hasn't rated yet = add new rating
				newTotalRatingValue = currentTotalRatingValue + rating;
				newReviewCount = currentReviewCount + 1;
				
				// Create new rating
				await this.ratingModel.create({
					userId: userIdObj,
					orgId: orgIdObj,
					rating: rating,
					...(finished && { orderId: finished._id }),
					...(comment !== undefined && { comment: comment.trim() }),
				});
			}

			// A shared demo company is read-only for visitors: its totals are not stored, only shown to this sandbox.
			if (isSharedForSandbox(org)) {
				return normalizeOrganizationFields(await this.withSandboxRatings(org.toObject()));
			}

			// Calculate average (avoid division by zero)
			if (newReviewCount > 0) {
				newAverageRating = Math.round((newTotalRatingValue / newReviewCount) * 10) / 10;
			} else {
				newAverageRating = 0;
			}

			// Update the organization
			const updatedOrg = await this.organizationModel
				.findByIdAndUpdate(
					orgIdObj,
					{
						$set: {
							totalRatingValue: newTotalRatingValue,
							reviewsCount: newReviewCount,
							orgAverageRating: newAverageRating,
						},
					},
					{ new: true }
				)
				.exec();

			if (!updatedOrg) {
				throw new InternalServerErrorException(Message.UPDATE_FAILED);
			}

			return normalizeOrganizationFields(updatedOrg.toObject());
		} catch (err) {
			console.log('Error, OrganizationService.rateOrganization:', err.message);
			if (err instanceof BadRequestException) throw err;
			throw new BadRequestException(Message.UPDATE_FAILED);
		}
	}
}
