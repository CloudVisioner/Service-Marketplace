/** Companies: create, read, list, update and like. */
import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { Organization, Organizations } from '../../libs/dto/organization/organization';
import { OrganizationInput, OrganizationInquiry } from '../../libs/dto/organization/organization.input';
import { OrganizationUpdate } from '../../libs/dto/organization/organization.update';
import { Message } from '../../libs/enums/common.enum';
import { T } from '../../libs/types/common';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { LikeService } from '../like/like.service';
import { LikeInput } from '../../libs/dto/like/like.input';
import { LikeGroup } from '../../libs/enums/like.enum';
import { OrganizationStatus, OrganizationType } from '../../libs/enums/organization.enum';
import { UserRole } from '../../libs/enums/user.enum';
import { getOrgType, stripMongoOperatorKeys, normalizeOrganizationFields, linkFirstOrganization } from './organization.helpers';

@Injectable()
export class OrganizationService {
	constructor(
		@InjectModel('Organization') private organizationModel: Model<Organization>,
		@InjectModel('User') private userModel: Model<any>,
		private likeService: LikeService,
	) {}

	/** Creates a company whose type must match the user's role. */
	public async createOrganization(userId: ObjectId, input: OrganizationInput): Promise<Organization> {
		// Ensure userId is properly converted to ObjectId
		const userIdObj = shapeIntoMongoObjectId(userId);
		

		// Verify the user exists in the database
		const creator = await this.userModel.findById(userIdObj).exec();
		if (!creator) {
			throw new BadRequestException(`User not found in database. The authentication token contains user ID ${userIdObj?.toString()}, but this user does not exist. Please log out and log back in with the correct account.`);
		}


		// Validate orgType matches user role
		// Rule: User.role = PROVIDER → owns SERVICE_PROVIDER org
		// Rule: User.role = BUYER → owns BUYER org
		// Rule: User.role = ADMIN → owns PLATFORM_ADMIN org
		if (creator.userRole === 'PROVIDER' && input.orgType !== 'SERVICE_PROVIDER') {
			throw new BadRequestException('PROVIDER users can only create SERVICE_PROVIDER organizations.');
		}
		if (creator.userRole === 'BUYER' && input.orgType !== 'BUYER') {
			throw new BadRequestException('BUYER users can only create BUYER organizations.');
		}
		if (creator.userRole === 'ADMIN' && input.orgType !== 'PLATFORM_ADMIN') {
			throw new BadRequestException('ADMIN users can only create PLATFORM_ADMIN organizations.');
		}

		// Check for duplicate organization name
		const existingName = await this.organizationModel.findOne({ organizationName: input.organizationName }).exec();
		if (existingName) {
			throw new BadRequestException('Organization with this name already exists. Please choose a different name.');
		}

		// Check for duplicate tax ID (only if provided)
		if (input.orgTaxId) {
		const existingTaxId = await this.organizationModel.findOne({ orgTaxId: input.orgTaxId }).exec();
		if (existingTaxId) {
			throw new BadRequestException('Organization with this tax ID already exists. Tax ID must be unique.');
			}
		}

		// Check for duplicate website URL (only if provided)
		if (input.organizationWebsiteUrl) {
		const existingWebsite = await this.organizationModel.findOne({ organizationWebsiteUrl: input.organizationWebsiteUrl }).exec();
		if (existingWebsite) {
			throw new BadRequestException('Organization with this website URL already exists. Website URL must be unique.');
			}
		}

		try {
			// Remove orgOwnerUserId from input if it exists (it's set automatically from authenticated user)
			const { orgOwnerUserId, ...cleanInput } = input as any;
			
			const orgData = {
				...cleanInput,
				orgOwnerUserId: userIdObj, // Ensure we use the authenticated user's ID
			};


			const result = await this.organizationModel.create(orgData);

			// Increment userOrgCount for the creator
			await this.userModel.findByIdAndUpdate(
				userIdObj,
				{ $inc: { userOrgCount: 1 } },
				{ new: true }
			).exec();
			await linkFirstOrganization(this.userModel, userIdObj, result._id);


			// Normalize subCategory to array
			return normalizeOrganizationFields(result.toObject());
		} catch (err) {
			console.log('Error, OrganizationService.createOrganization:', err.message);
			// Check for MongoDB duplicate key errors
			if (err.code === 11000) {
				const field = Object.keys(err.keyPattern)[0];
				if (field === 'organizationName') {
					throw new BadRequestException('Organization with this name already exists.');
				} else if (field === 'orgTaxId') {
					throw new BadRequestException('Organization with this tax ID already exists.');
				} else if (field === 'organizationWebsiteUrl') {
					throw new BadRequestException('Organization with this website URL already exists.');
				}
			}
			throw new BadRequestException(err.message || Message.CREATE_FAILED);
		}
	}

	public async getOrganization(orgId: ObjectId, userId?: ObjectId | null, userRole?: string): Promise<Organization> {
		const orgIdObj = shapeIntoMongoObjectId(orgId);

		const result = await this.organizationModel
			.aggregate([
				{ $match: { _id: orgIdObj } },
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
			throw new InternalServerErrorException(Message.NO_DATA_FOUND);
		}

		const org = result[0];

		// Check access level: Admin gets full access, Owner gets full access, Others get public data only
		const userIdObj = userId ? shapeIntoMongoObjectId(userId) : null;
		const orgOwnerId = shapeIntoMongoObjectId(org.orgOwnerUserId);
		const isAdmin = userRole === UserRole.ADMIN;
		const isOwner = userIdObj && orgOwnerId.equals(userIdObj);

		// If user is not admin and not owner, hide sensitive fields
		if (!isAdmin && !isOwner) {
			// Hide sensitive fields for public access
			org.orgTaxId = null;
			org.deletedAt = null;
		}

		// Populate meLiked if user is authenticated
		if (userId) {
			const likeInput: LikeInput = {
				userId: userId,
				likeRefId: orgIdObj,
				likeGroup: LikeGroup.ORGANIZATION,
			};
			org.meLiked = await this.likeService.checkLikeExistence(likeInput);
		}

		// Normalize subCategory to array
		return normalizeOrganizationFields(org);
	}

	public async getOrganizations(input: OrganizationInquiry): Promise<Organizations> {
		const match: T = {};

		if (input.text) {
			match.$or = [
				{ organizationName: { $regex: input.text, $options: 'i' } },
				{ organizationDescription: { $regex: input.text, $options: 'i' } },
				{ orgCountry: { $regex: input.text, $options: 'i' } },
				{ orgCity: { $regex: input.text, $options: 'i' } },
			];
		}

		const sort: T = { [input?.sort ?? 'createdAt']: -1 };

		const result = await this.organizationModel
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
			])
			.exec();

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

	public async getMyOrganizations(userId: ObjectId): Promise<Organization[]> {
		const result = await this.organizationModel
			.find({
				orgOwnerUserId: userId,
			})
			.sort({ createdAt: -1 })
			.exec();

		// Normalize subCategory for each organization
		return result.map((org: any) => normalizeOrganizationFields(org));
	}

	public async updateOrganization(userId: ObjectId, userRole: string, input: OrganizationUpdate): Promise<Organization> {
		if (!input.orgId) {
			throw new BadRequestException('Organization ID is required.');
		}

		const orgIdObj = shapeIntoMongoObjectId(input.orgId);
		const userIdObj = shapeIntoMongoObjectId(userId);

		// First, check if the organization exists
		const org = await this.organizationModel.findById(orgIdObj).exec();

		if (!org) {
			throw new BadRequestException('Organization does not exist.');
		}

		// Check if user is admin OR the organization creator/owner
		const orgOwnerId = shapeIntoMongoObjectId(org.orgOwnerUserId);
		const isAdmin = userRole === UserRole.ADMIN;
		const isOwner = orgOwnerId.equals(userIdObj);

		if (!isAdmin && !isOwner) {
			throw new BadRequestException('Only the organization creator or admin can update this organization.');
		}

		// Remove orgId and orgOwnerUserId from input to prevent modification
		const { orgId, orgOwnerUserId, organizationContactEmail, organizationImage, ...updateData } = input as any;
		
		// Map organizationContactEmail to organizationEmail for database
		if (organizationContactEmail !== undefined) {
			updateData.organizationEmail = organizationContactEmail;
		}

		// Handle organizationImage: convert array to string if frontend sends array
		if (organizationImage !== undefined) {
			if (Array.isArray(organizationImage)) {
				// Frontend sent array, take first element
				updateData.organizationImage = organizationImage.length > 0 ? organizationImage[0] : null;
			} else if (typeof organizationImage === 'string') {
				// Frontend sent string (correct format)
				updateData.organizationImage = organizationImage;
			} else {
				// Invalid type, set to null
				updateData.organizationImage = null;
			}
		}

		// If orgType is being updated, validate it matches user role
		if (updateData.orgType) {
			const user = await this.userModel.findById(userIdObj).exec();
			if (user) {
				// Rule: User.role = PROVIDER → owns SERVICE_PROVIDER org
				// Rule: User.role = BUYER → owns BUYER org
				// Rule: User.role = ADMIN → owns PLATFORM_ADMIN org
				if (user.userRole === 'PROVIDER' && updateData.orgType !== 'SERVICE_PROVIDER') {
					throw new BadRequestException('PROVIDER users can only have SERVICE_PROVIDER organizations.');
				}
				if (user.userRole === 'BUYER' && updateData.orgType !== 'BUYER') {
					throw new BadRequestException('BUYER users can only have BUYER organizations.');
				}
				if (user.userRole === 'ADMIN' && updateData.orgType !== 'PLATFORM_ADMIN') {
					throw new BadRequestException('ADMIN users can only have PLATFORM_ADMIN organizations.');
				}
			}
		}

		// Prevent updating unique fields if they conflict with existing organizations
		if (updateData.organizationName && updateData.organizationName !== org.organizationName) {
			const existingName = await this.organizationModel
				.findOne({ organizationName: updateData.organizationName, _id: { $ne: orgIdObj } })
				.exec();
			if (existingName) {
				throw new BadRequestException('Organization with this name already exists. Please choose a different name.');
			}
		}

		if (updateData.orgTaxId && updateData.orgTaxId !== org.orgTaxId) {
			const existingTaxId = await this.organizationModel
				.findOne({ orgTaxId: updateData.orgTaxId, _id: { $ne: orgIdObj } })
				.exec();
			if (existingTaxId) {
				throw new BadRequestException('Organization with this tax ID already exists. Tax ID must be unique.');
			}
		}

		if (updateData.organizationWebsiteUrl && updateData.organizationWebsiteUrl !== org.organizationWebsiteUrl) {
			const existingWebsite = await this.organizationModel
				.findOne({ organizationWebsiteUrl: updateData.organizationWebsiteUrl, _id: { $ne: orgIdObj } })
				.exec();
			if (existingWebsite) {
				throw new BadRequestException('Organization with this website URL already exists. Website URL must be unique.');
			}
		}

		const cleanedUpdate = stripMongoOperatorKeys(updateData as Record<string, unknown>);

		const result = await this.organizationModel
			.findByIdAndUpdate(orgIdObj, cleanedUpdate, {
				new: true,
			})
			.exec();

		if (!result) {
			throw new InternalServerErrorException(Message.UPDATE_FAILED);
		}

		// Normalize subCategory to array
		return normalizeOrganizationFields(result.toObject());
	}

	public async likeTargetOrganization(userId: ObjectId, orgId: ObjectId): Promise<Organization> {
		const orgIdObj = shapeIntoMongoObjectId(orgId);
		const userIdObj = shapeIntoMongoObjectId(userId);

		// First check if organization exists and is active
		const orgCheck = await this.organizationModel
			.findOne({ _id: orgIdObj, orgStatus: OrganizationStatus.ACTIVE })
			.lean()
			.exec();
		if (!orgCheck) throw new InternalServerErrorException(Message.NO_DATA_FOUND);

		// Rule: Only SERVICE_PROVIDER orgs can be liked
		const orgType = getOrgType(orgCheck);
		if (orgType !== OrganizationType.SERVICE_PROVIDER) {
			throw new BadRequestException('Only SERVICE_PROVIDER organizations can be liked.');
		}

		const input: LikeInput = {
			userId: userIdObj,
			likeRefId: orgIdObj,
			likeGroup: LikeGroup.ORGANIZATION,
		};

		// Toggle the like (this updates orgTotalLikes in the database)
		await this.likeService.toggleLike(input);

		// Re-fetch the organization AFTER toggling to get updated orgTotalLikes count
		const result = await this.organizationModel
			.aggregate([
				{ $match: { _id: orgIdObj, orgStatus: OrganizationStatus.ACTIVE } },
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

		if (!result.length) throw new InternalServerErrorException(Message.NO_DATA_FOUND);

		const org = result[0];

		// Populate meLiked to show if current user liked this organization
		org.meLiked = await this.likeService.checkLikeExistence(input);

		// Normalize subCategory to array
		return normalizeOrganizationFields(org);
	}
}
