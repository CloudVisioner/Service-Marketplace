import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { Organization } from '../../libs/dto/organization/organization';
import { ProviderOrganizationInput, UpdateProviderOrganizationInput } from '../../libs/dto/organization/organization.input';
import { Message } from '../../libs/enums/common.enum';
import { T } from '../../libs/types/common';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { OrganizationStatus, OrganizationType } from '../../libs/enums/organization.enum';
import { UserRole } from '../../libs/enums/user.enum';
import { getOrgType, stripMongoOperatorKeys, normalizeOrganizationFields } from './organization.helpers';

@Injectable()
export class ProviderOrganizationService {
	constructor(
		@InjectModel('Organization') private organizationModel: Model<Organization>,
		@InjectModel('User') private userModel: Model<any>,
	) {}

	/**
	 * Get provider organization for the logged-in provider.
	 * Returns null if provider has no organization yet.
	 */
	public async getProviderOrganization(userId: ObjectId): Promise<Organization | null> {
		const userIdObj = shapeIntoMongoObjectId(userId);

		// Verify user exists and is a PROVIDER
		const user = await this.userModel.findById(userIdObj).exec();
		if (!user) {
			throw new BadRequestException('User not found.');
		}
		if (user.userRole !== UserRole.PROVIDER) {
			throw new BadRequestException('Only PROVIDER users can get provider organization.');
		}

		const result = await this.organizationModel
			.aggregate([
				{
					$match: {
						orgOwnerUserId: userIdObj,
						orgType: 'SERVICE_PROVIDER',
					},
				},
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
			return null;
		}

		const org = result[0];
		// Note: myRating is not needed here since provider is viewing their own org

		return normalizeOrganizationFields(org);
	}

	// =========================================================================
	// PROVIDER-SPECIFIC ORGANIZATION PROFILE APIs
	// =========================================================================

	/**
	 * Create provider organization profile.
	 * Auto-sets orgType=SERVICE_PROVIDER and orgStatus=ACTIVE.
	 */
	public async createProviderOrgProf(userId: ObjectId, input: ProviderOrganizationInput): Promise<Organization> {
		const userIdObj = shapeIntoMongoObjectId(userId);

		// Verify user exists and is a PROVIDER
		const user = await this.userModel.findById(userIdObj).exec();
		if (!user) {
			throw new BadRequestException('User not found.');
		}
		if (user.userRole !== UserRole.PROVIDER) {
			throw new BadRequestException('Only PROVIDER users can create provider organization profiles.');
		}

		// Check if user already has a provider organization
		const existingOrg = await this.organizationModel
			.findOne({
				orgOwnerUserId: userIdObj,
				orgType: 'SERVICE_PROVIDER',
			})
			.exec();

		if (existingOrg) {
			throw new BadRequestException('You already have a provider organization. Use updateProviderOrgProf to update it.');
		}

		// Check for duplicate organization name
		const existingName = await this.organizationModel.findOne({ organizationName: input.organizationName }).exec();
		if (existingName) {
			throw new BadRequestException('Organization with this name already exists. Please choose a different name.');
		}

		try {
			// Only save fields that come from frontend input + required system fields
			// Explicitly set unnecessary fields to undefined so MongoDB doesn't save them with defaults
			const orgData: any = {
				orgType: 'SERVICE_PROVIDER',
				orgStatus: OrganizationStatus.ACTIVE,
				organizationName: input.organizationName,
				organizationDescription: input.organizationDescription || null,
				organizationEmail: input.organizationContactEmail || null, // Save to organizationEmail field in DB
				orgCountry: input.organizationCountry || null, // DB field is orgCountry, but API uses organizationCountry
				categoryId: input.organizationCategories || [],
				subCategory: input.organizationSubCategories || [],
				organizationImage: input.organizationImage || null, // Save organizationImage as string (not array)
				budgetRange: input.budgetRange || null, // Save budgetRange
				orgOwnerUserId: userIdObj,
				// Explicitly exclude unnecessary fields by setting to undefined
				// MongoDB will NOT save undefined fields, preventing default values from being applied
				orgTotalProjects: undefined,
				orgResponseTimeAvg: undefined,
				orgSkills: undefined,
				orgAverageRating: undefined,
				orgTotalLikes: undefined,
				orgTotalViews: undefined,
				organizationHourlyRate: undefined,
				organizationTeamSize: undefined,
				organizationSpecialties: undefined,
				organizationWebsiteUrl: undefined,
				organizationPhoneNumber: undefined,
				industries: undefined,
				minProjectSize: undefined,
				badges: undefined,
				reviewsCount: undefined,
				serviceTitle: undefined,
				orgTaxId: undefined,
				orgCity: undefined,
			};

			// Remove undefined fields before saving (clean object)
			Object.keys(orgData).forEach(key => {
				if (orgData[key] === undefined) {
					delete orgData[key];
				}
			});

			const result = await this.organizationModel.create(orgData);

			// Explicitly unset unnecessary fields that MongoDB created with defaults
			// These fields are not needed for provider organizations
			await this.organizationModel.findByIdAndUpdate(
				result._id,
				{
					$unset: {
						orgTotalProjects: '',
						orgResponseTimeAvg: '',
						orgSkills: '',
						orgAverageRating: '',
						orgTotalLikes: '',
						orgTotalViews: '',
						organizationHourlyRate: '',
						organizationTeamSize: '',
						organizationSpecialties: '',
						organizationWebsiteUrl: '',
						organizationPhoneNumber: '',
						industries: '',
						minProjectSize: '',
						badges: '',
						reviewsCount: '',
						serviceTitle: '',
						orgTaxId: '',
						orgCity: '',
					},
				},
				{ new: true }
			).exec();

			// Increment userOrgCount for the creator
			await this.userModel.findByIdAndUpdate(
				userIdObj,
				{ $inc: { userOrgCount: 1 } },
				{ new: true }
			).exec();

			// Update user's organization reference
			await this.userModel.findByIdAndUpdate(
				userIdObj,
				{ userOrganizationId: result._id },
				{ new: true }
			).exec();

			return normalizeOrganizationFields(result.toObject());
		} catch (err) {
			console.log('Error, OrganizationService.createProviderOrgProf:', err.message);
			if (err instanceof BadRequestException) throw err;
			throw new BadRequestException(Message.CREATE_FAILED);
		}
	}

	/**
	 * Update provider organization profile.
	 * Only allows updating specific provider fields.
	 */
	public async updateProviderOrgProf(userId: ObjectId, input: UpdateProviderOrganizationInput): Promise<Organization> {
		const userIdObj = shapeIntoMongoObjectId(userId);
		const orgIdObj = shapeIntoMongoObjectId(input.organizationId);

		// Verify user exists and is a PROVIDER
		const user = await this.userModel.findById(userIdObj).exec();
		if (!user) {
			throw new BadRequestException('User not found.');
		}
		if (user.userRole !== UserRole.PROVIDER) {
			throw new BadRequestException('Only PROVIDER users can update provider organization profiles.');
		}

		// Fetch the organization
		const org = await this.organizationModel.findById(orgIdObj).exec();
		if (!org) {
			throw new BadRequestException('Organization not found.');
		}

		// Verify user owns this organization
		const orgOwnerId = shapeIntoMongoObjectId(org.orgOwnerUserId);
		if (!orgOwnerId.equals(userIdObj)) {
			throw new BadRequestException('You can only update your own organization.');
		}

		// Verify it's a SERVICE_PROVIDER organization
		const orgType = getOrgType(org);
		if (orgType !== OrganizationType.SERVICE_PROVIDER) {
			throw new BadRequestException('This is not a provider organization.');
		}

		// Check for duplicate organization name (if name is being changed)
		if (input.organizationName && input.organizationName !== org.organizationName) {
			const existingName = await this.organizationModel
				.findOne({
					organizationName: input.organizationName,
					_id: { $ne: orgIdObj },
				})
				.exec();
			if (existingName) {
				throw new BadRequestException('Organization with this name already exists. Please choose a different name.');
			}
		}

		try {
			// Build update object with only provided fields
			const updateData: T = {};

			if (input.organizationName !== undefined) {
				updateData.organizationName = input.organizationName;
			}
			if (input.organizationDescription !== undefined) {
				updateData.organizationDescription = input.organizationDescription;
			}
			if (input.organizationContactEmail !== undefined) {
				updateData.organizationEmail = input.organizationContactEmail; // Save to organizationEmail field in DB
			}
			if (input.organizationCountry !== undefined) {
				updateData.orgCountry = input.organizationCountry;
			}
			if (input.organizationCategories !== undefined) {
				updateData.categoryId = input.organizationCategories;
			}
			if (input.organizationSubCategories !== undefined) {
				updateData.subCategory = input.organizationSubCategories;
			}
			if (input.organizationImage !== undefined) {
				updateData.organizationImage = input.organizationImage;
			}
			if (input.budgetRange !== undefined) {
				updateData.budgetRange = input.budgetRange;
			}

			const cleanedProviderUpdate = stripMongoOperatorKeys(updateData as Record<string, unknown>);

			// If no fields to update, return the existing organization
			if (Object.keys(cleanedProviderUpdate).length === 0) {
				return normalizeOrganizationFields(org.toObject());
			}

			const updatedOrg = await this.organizationModel
				.findByIdAndUpdate(orgIdObj, cleanedProviderUpdate, { new: true })
				.exec();

			if (!updatedOrg) {
				throw new InternalServerErrorException(Message.UPDATE_FAILED);
			}

			return normalizeOrganizationFields(updatedOrg.toObject());
		} catch (err) {
			console.log('Error, OrganizationService.updateProviderOrgProf:', err.message);
			if (err instanceof BadRequestException) throw err;
			throw new BadRequestException(Message.UPDATE_FAILED);
		}
	}
}
