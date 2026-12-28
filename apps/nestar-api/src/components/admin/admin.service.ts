/** Admin actions: users, companies, hiding content, reviews and dashboard numbers. Changes are written to the audit log. */
import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { GetAllUsersResponse, GetAllOrganizationsResponse, AdminOrganization, DashboardStatistics, GetAllReviewsResponse } from '../../libs/dto/admin/admin.output';
import { GetAllUsersInput, GetAllOrganizationsInput, GetAllReviewsInput, HideableContent } from '../../libs/dto/admin/admin.input';
import { User } from '../../libs/dto/user/user';
import { Organization } from '../../libs/dto/organization/organization';
import { UserStatus, UserRole } from '../../libs/enums/user.enum';
import { OrganizationStatus } from '../../libs/enums/organization.enum';
import { Message } from '../../libs/enums/common.enum';
import { T } from '../../libs/types/common';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { ADMIN_ROLES } from '../../libs/account-status';
import { containsText } from '../../libs/search';
import { createdRange } from '../../libs/created-range';
import { countActiveSandboxes } from '../../demo/sandbox';
import { AuditService } from './audit/audit.service';
import { AuditAction, AuditTargetType } from '../../libs/enums/admin.enum';

@Injectable()
export class AdminService {
	constructor(
		@InjectModel('User') private userModel: Model<User>,
		@InjectModel('Organization') private organizationModel: Model<Organization>,
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<any>,
		@InjectModel('Quote') private quoteModel: Model<any>,
		@InjectModel('Order') private orderModel: Model<any>,
		@InjectModel('Rating') private ratingModel: Model<any>,
		private auditService: AuditService,
	) {}

	// ============================================================================
	// USER MANAGEMENT
	// ============================================================================

	/**
	 * Get all users with pagination and filtering
	 */
	public async getAllUsers(input: GetAllUsersInput): Promise<GetAllUsersResponse> {
		const match: T = {};
		const { text, userRole, userStatus, createdAtFrom, createdAtTo } = input.search ?? {};

		if (text?.trim()) {
			// One box: nick, email, or the name of the user's company (owned or joined).
			const like = containsText(text);
			const orgs = await this.organizationModel.db
				.collection('organizations')
				.find({ organizationName: like }, { projection: { _id: 1, orgOwnerUserId: 1 } })
				.toArray();
			match.$or = [
				{ userNick: like },
				{ userEmail: like },
				{ _id: { $in: orgs.map((o) => o.orgOwnerUserId).filter(Boolean) } },
				{ userOrganizationId: { $in: orgs.map((o) => o._id) } },
			];
		}
		// "Admin" means every admin role.
		if (userRole) match.userRole = ADMIN_ROLES.includes(userRole) ? { $in: ADMIN_ROLES } : userRole;
		if (userStatus) match.userStatus = userStatus;
		const createdAt = createdRange({ createdAtFrom, createdAtTo });
		if (createdAt) match.createdAt = createdAt;

		const result = await this.userModel
			.aggregate([
				{ $match: match },
				{ $sort: { createdAt: -1 } },
				{
					$facet: {
						list: [
							{ $skip: (input.page - 1) * input.limit },
							{ $limit: input.limit },
							{ $lookup: { from: 'organizations', localField: '_id', foreignField: 'orgOwnerUserId', as: 'owned' } },
							{ $lookup: { from: 'organizations', localField: 'userOrganizationId', foreignField: '_id', as: 'joined' } },
							{
								$addFields: {
									organizationName: { $first: { $concatArrays: ['$owned.organizationName', '$joined.organizationName'] } },
								},
							},
							{ $project: { owned: 0, joined: 0, userPassword: 0 } },
						],
						metaCounter: [{ $count: 'total' }],
					},
				},
			])
			.exec();

		return (result[0] as GetAllUsersResponse) ?? { list: [], metaCounter: [{ total: 0 }] };
	}

	/**
	 * Get user by ID
	 */
	public async getUserById(userId: string): Promise<User> {
		const userIdObj = shapeIntoMongoObjectId(userId);
		const user = await this.userModel.findById(userIdObj).exec();

		if (!user) {
			throw new NotFoundException('User not found.');
		}

		const [serviceRequestCount, quoteCount, orgCount] = await Promise.all([
			this.serviceRequestModel.countDocuments({ reqCreatedByUserId: userIdObj }).exec(),
			this.quoteModel.countDocuments({ quoteCreatedByUserId: userIdObj }).exec(),
			this.organizationModel.countDocuments({ orgOwnerUserId: userIdObj }).exec(),
		]);

		const plain = typeof (user as any).toObject === 'function' ? (user as any).toObject() : { ...user };
		return {
			...plain,
			userTotalServiceRequests: serviceRequestCount,
			userTotalQuotes: quoteCount,
			userOrgCount: orgCount,
		} as User;
	}

	/** Suspends an account. Admins cannot suspend themselves and one active admin always remains. */
	public async suspendUser(userId: string, adminId: ObjectId): Promise<User> {
		const userIdObj = shapeIntoMongoObjectId(userId);
		if (String(userIdObj) === String(adminId)) throw new BadRequestException('You cannot suspend your own account.');
		const user = await this.userModel.findById(userIdObj).exec();
		if (!user) {
			throw new NotFoundException('User not found.');
		}
		if (user.userStatus === UserStatus.SUSPENDED) {
			throw new BadRequestException('User is already suspended.');
		}

		const result = await this.userModel.findByIdAndUpdate(userIdObj, { userStatus: UserStatus.SUSPENDED }, { new: true }).exec();
		if (!result) {
			throw new InternalServerErrorException(Message.UPDATE_FAILED);
		}
		await this.keepOneAdmin(userIdObj, { userStatus: user.userStatus });

		await this.auditService.logAction(AuditAction.USER_SUSPENDED, AuditTargetType.USER, userIdObj, user.userNick, 'User suspended by admin', adminId);
		return result;
	}

	/** Gives or removes the admin role. Nobody can remove their own, and one active admin always stays. */
	public async setUserAdmin(userId: string, makeAdmin: boolean, adminId: ObjectId): Promise<User> {
		const userIdObj = shapeIntoMongoObjectId(userId);
		if (!makeAdmin && String(userIdObj) === String(adminId)) throw new BadRequestException('You cannot remove your own admin role.');
		const user: any = await this.userModel.findById(userIdObj).exec();
		if (!user) throw new NotFoundException('User not found.');
		const isAdmin = ADMIN_ROLES.includes(user.userRole);
		if (makeAdmin && isAdmin) throw new BadRequestException('This user is already an admin.');
		if (!makeAdmin && !isAdmin) throw new BadRequestException('This user is not an admin.');
		if (makeAdmin && (user.isDemo || user.userStatus !== UserStatus.ACTIVE)) {
			throw new BadRequestException('A demo or suspended account cannot be an admin.');
		}

		let role = UserRole.ADMIN;
		if (!makeAdmin) {
			// Back to what their company says they are.
			const provides = await this.organizationModel.exists({ orgOwnerUserId: userIdObj, orgType: 'SERVICE_PROVIDER' });
			role = provides ? UserRole.PROVIDER : UserRole.BUYER;
		}
		const result = await this.userModel.findByIdAndUpdate(userIdObj, { userRole: role }, { new: true }).exec();
		if (!result) throw new InternalServerErrorException(Message.UPDATE_FAILED);
		await this.keepOneAdmin(userIdObj, { userRole: user.userRole });

		const action = makeAdmin ? AuditAction.USER_MADE_ADMIN : AuditAction.USER_ADMIN_REMOVED;
		await this.auditService.logAction(action, AuditTargetType.USER, userIdObj, user.userNick, `Role changed from ${user.userRole} to ${role}`, adminId);
		return result;
	}

	/** Safety net for two admins acting at the same moment: if nobody is left, the change is taken back. */
	private async keepOneAdmin(changedUserId: any, undo: Record<string, any>): Promise<void> {
		const left = await this.userModel.countDocuments({ userRole: { $in: ADMIN_ROLES as UserRole[] }, userStatus: UserStatus.ACTIVE }).exec();
		if (left) return;
		await this.userModel.updateOne({ _id: changedUserId }, undo).exec();
		throw new BadRequestException('There must be at least one active admin.');
	}

	/**
	 * Activate user
	 */
	public async activateUser(userId: string, adminId: ObjectId): Promise<User> {
		const userIdObj = shapeIntoMongoObjectId(userId);
		const user = await this.userModel.findById(userIdObj).exec();

		if (!user) {
			throw new NotFoundException('User not found.');
		}

		if (user.userStatus === UserStatus.ACTIVE) {
			throw new BadRequestException('User is already active.');
		}

		const result = await this.userModel.findByIdAndUpdate(
			userIdObj,
			{ userStatus: UserStatus.ACTIVE },
			{ new: true },
		).exec();

		if (!result) {
			throw new InternalServerErrorException(Message.UPDATE_FAILED);
		}

		// Log audit action
		await this.auditService.logAction(
			AuditAction.USER_ACTIVATED,
			AuditTargetType.USER,
			userIdObj,
			user.userNick,
			`User activated by admin`,
			adminId,
		);

		return result;
	}

	// ============================================================================
	// ORGANIZATION MANAGEMENT
	// ============================================================================

	/**
	 * Get all organizations with pagination and filtering
	 */
	public async getAllOrganizations(input: GetAllOrganizationsInput): Promise<GetAllOrganizationsResponse> {
		const match: T = {};

		if (input.search) {
			if (input.search.organizationName) {
				match.organizationName = containsText(input.search.organizationName);
			}
			if (input.search.organizationType) {
				match.orgType = input.search.organizationType;
			}
			if (input.search.organizationStatus) {
				match.orgStatus = input.search.organizationStatus;
			}
			if (input.search.organizationCountry) {
				match.orgCountry = containsText(input.search.organizationCountry);
			}
			if (input.search.createdAtFrom || input.search.createdAtTo) {
				match.createdAt = {};
				if (input.search.createdAtFrom) {
					match.createdAt.$gte = new Date(input.search.createdAtFrom);
				}
				if (input.search.createdAtTo) {
					match.createdAt.$lte = new Date(input.search.createdAtTo);
				}
			}
		}

		const result = await this.organizationModel
			.aggregate([
				{ $match: match },
				{ $sort: { createdAt: -1 } },
				{
					$facet: {
						list: [
							{ $skip: (input.page - 1) * input.limit },
							{ $limit: input.limit },
							{ $lookup: { from: 'users', localField: 'orgOwnerUserId', foreignField: '_id', as: 'members' } },
							{ $lookup: { from: 'serviceRequests', localField: '_id', foreignField: 'reqBuyerOrgId', as: 'requests' } },
							{ $lookup: { from: 'quotes', localField: '_id', foreignField: 'quoteProviderOrgId', as: 'quotes' } },
							{ $lookup: { from: 'orders', localField: '_id', foreignField: 'orderProviderOrgId', as: 'sold' } },
							{ $lookup: { from: 'orders', localField: '_id', foreignField: 'orderBuyerOrgId', as: 'bought' } },
							{
								$addFields: {
									memberCount: { $size: '$members' },
									requestCount: { $size: '$requests' },
									quoteCount: { $size: '$quotes' },
									orderCount: { $add: [{ $size: '$sold' }, { $size: '$bought' }] },
									organizationType: '$orgType',
									organizationStatus: '$orgStatus',
								},
							},
							{ $project: { members: 0, requests: 0, quotes: 0, sold: 0, bought: 0 } },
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

	/** Suspends a company. */
	public async suspendOrganization(organizationId: string, adminId: ObjectId): Promise<AdminOrganization> {
		const orgIdObj = shapeIntoMongoObjectId(organizationId);
		const org = await this.organizationModel.findById(orgIdObj).exec();

		if (!org) {
			throw new NotFoundException('Organization not found.');
		}

		const result = await this.organizationModel.findByIdAndUpdate(
			orgIdObj,
			{ orgStatus: OrganizationStatus.SUSPENDED },
			{ new: true },
		).exec();

		if (!result) {
			throw new InternalServerErrorException(Message.UPDATE_FAILED);
		}

		// Log audit action
		await this.auditService.logAction(
			AuditAction.ORG_SUSPENDED,
			AuditTargetType.ORGANIZATION,
			orgIdObj,
			org.organizationName,
			`Organization suspended by admin`,
			adminId,
		);

		const memberCount = await this.userModel.countDocuments({ _id: org.orgOwnerUserId }).exec();

		return {
			...result.toObject(),
			organizationType: (result as any).orgType,
			organizationStatus: (result as any).orgStatus,
			memberCount,
		} as AdminOrganization;
	}

	public async activateOrganization(organizationId: string, adminId: ObjectId): Promise<AdminOrganization> {
		const orgIdObj = shapeIntoMongoObjectId(organizationId);
		const result: any = await this.organizationModel.findByIdAndUpdate(orgIdObj, { orgStatus: OrganizationStatus.ACTIVE }, { new: true }).exec();
		if (!result) throw new NotFoundException('Organization not found.');
		await this.auditService.logAction(AuditAction.ORG_ACTIVATED, AuditTargetType.ORGANIZATION, orgIdObj, result.organizationName, 'Organization activated by admin', adminId);
		return { ...result.toObject(), organizationType: result.orgType, organizationStatus: result.orgStatus };
	}

	// ============================================================================
	// HIDE AND UNHIDE (nothing is deleted)
	// ============================================================================

	/** Hides or shows a request, quote or review without deleting it. */
	public async setContentHidden(type: HideableContent, id: string, hidden: boolean, adminId: ObjectId): Promise<boolean> {
		const _id = shapeIntoMongoObjectId(id);
		const model: Model<any> = { REQUEST: this.serviceRequestModel, QUOTE: this.quoteModel, REVIEW: this.ratingModel }[type];
		const change = hidden
			? { $set: { isHidden: true, hiddenAt: new Date(), hiddenBy: adminId } }
			: { $unset: { isHidden: 1, hiddenAt: 1, hiddenBy: 1 } };
		// Only a real change: a second click must not count a review twice.
		const before: any = await model.findOneAndUpdate({ _id, isHidden: hidden ? { $ne: true } : true }, change).lean().exec();
		if (!before) {
			if (await model.exists({ _id })) return true;
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}
		if (type === 'REVIEW') await this.countReview(before, hidden ? -1 : 1);

		const targets = {
			REQUEST: [AuditTargetType.SERVICE_REQUEST, before.reqTitle],
			QUOTE: [AuditTargetType.QUOTE, before.quoteMessage],
			REVIEW: [AuditTargetType.REVIEW, before.comment],
		}[type] as [AuditTargetType, string];
		const action = hidden ? AuditAction.CONTENT_HIDDEN : AuditAction.CONTENT_UNHIDDEN;
		const name = String(targets[1] || id).slice(0, 80);
		await this.auditService.logAction(action, targets[0], _id, name, hidden ? 'Hidden by admin' : 'Shown again by admin', adminId);
		return true;
	}

	/** Takes a hidden review out of the company's stars and count, or puts it back. */
	private async countReview(review: any, sign: 1 | -1): Promise<void> {
		const org: any = await this.organizationModel.findById(review.orgId).lean().exec();
		// A visitor's review of a shared demo company was never stored in its totals.
		if (!org || (review.demoSandboxId && !org.demoSandboxId)) return;
		const count = Math.max((org.reviewsCount || 0) + sign, 0);
		const total = count ? Math.max((org.totalRatingValue || 0) + sign * review.rating, 0) : 0;
		await this.organizationModel
			.updateOne({ _id: org._id }, { reviewsCount: count, totalRatingValue: total, orgAverageRating: count ? Math.round((total / count) * 10) / 10 : 0 })
			.exec();
	}

	public async getAllReviews(input: GetAllReviewsInput): Promise<GetAllReviewsResponse> {
		const match: T = {};
		if (input.text?.trim()) {
			// By the words in the review or the reviewed company's name.
			const like = containsText(input.text);
			const orgs = await this.organizationModel.db.collection('organizations').find({ organizationName: like }, { projection: { _id: 1 } }).toArray();
			match.$or = [{ comment: like }, { orgId: { $in: orgs.map((o) => o._id) } }];
		}
		const result = await this.ratingModel
			.aggregate([
				{ $match: match },
				{ $sort: { createdAt: -1 } },
				{
					$facet: {
						list: [
							{ $skip: (input.page - 1) * input.limit },
							{ $limit: input.limit },
							{ $lookup: { from: 'organizations', localField: 'orgId', foreignField: '_id', as: 'org' } },
							{ $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'author' } },
							{ $addFields: { organizationName: { $first: '$org.organizationName' }, authorNick: { $first: '$author.userNick' } } },
							{ $project: { org: 0, author: 0 } },
						],
						metaCounter: [{ $count: 'total' }],
					},
				},
			])
			.exec();
		return (result[0] as GetAllReviewsResponse) ?? { list: [], metaCounter: [{ total: 0 }] };
	}

	// ============================================================================
	// DASHBOARD
	// ============================================================================

	/** Real numbers only: demo records are never counted. "This week" means the last 7 days. */
	public async getDashboardStatistics(): Promise<DashboardStatistics> {
		const week = { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) };
		const real = { isDemo: { $ne: true } };
		const db = this.userModel.db;
		const [buyers, providers, newUsersWeek, requestsTotal, requestsWeek, ordersTotal, ordersWeek, openMessages, activeDemos] = await Promise.all([
			this.userModel.countDocuments({ ...real, userRole: UserRole.BUYER }).exec(),
			this.userModel.countDocuments({ ...real, userRole: UserRole.PROVIDER }).exec(),
			this.userModel.countDocuments({ ...real, createdAt: week }).exec(),
			this.serviceRequestModel.countDocuments(real).exec(),
			this.serviceRequestModel.countDocuments({ ...real, createdAt: week }).exec(),
			this.orderModel.countDocuments(real).exec(),
			this.orderModel.countDocuments({ ...real, createdAt: week }).exec(),
			db.collection('supportRequests').countDocuments({ status: { $ne: 'DONE' } }),
			countActiveSandboxes(db),
		]);
		const recent = (model: Model<any>, orgFields: [string, string][]) =>
			model
				.aggregate([
					{ $match: real },
					{ $sort: { createdAt: -1 } },
					{ $limit: 5 },
					...orgFields.flatMap(([localField, as]): any[] => [
						{ $lookup: { from: 'organizations', localField, foreignField: '_id', as } },
						{ $unwind: { path: `$${as}`, preserveNullAndEmptyArrays: true } },
					]),
				])
				.exec();
		const [recentServiceRequests, recentOrders] = await Promise.all([
			recent(this.serviceRequestModel, [['reqBuyerOrgId', 'reqBuyerOrgData']]),
			recent(this.orderModel, [['orderBuyerOrgId', 'orderBuyerOrgData'], ['orderProviderOrgId', 'orderProviderOrgData']]),
		]);
		return { buyers, providers, newUsersWeek, requestsTotal, requestsWeek, ordersTotal, ordersWeek, openMessages, activeDemos, recentServiceRequests, recentOrders };
	}
}
