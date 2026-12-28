import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { Organization } from '../../libs/dto/organization/organization';
import { BuyerOrganizationInput } from '../../libs/dto/organization/organization.input';
import { Message } from '../../libs/enums/common.enum';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { OrganizationStatus } from '../../libs/enums/organization.enum';
import { stripMongoOperatorKeys, unsetWithoutSetOverlap, normalizeOrganizationFields, linkFirstOrganization } from './organization.helpers';

@Injectable()
export class BuyerOrganizationService {
	constructor(
		@InjectModel('Organization') private organizationModel: Model<Organization>,
		@InjectModel('User') private userModel: Model<any>,
	) {}

	// =========================================================================
	// BUYER-SPECIFIC ORGANIZATION APIS
	// =========================================================================

	/**
	 * Creates or updates a BUYER organization.
	 * - If the user already has a BUYER org, updates it.
	 * - If not, creates a new BUYER org.
	 * - Auto-sets orgType=BUYER and orgStatus=ACTIVE.
	 */
	public async createOrUpdateBuyerOrganization(
		userId: ObjectId,
		input: BuyerOrganizationInput,
	): Promise<Organization> {
		const userIdObj = shapeIntoMongoObjectId(userId);

		// Strip out fields that shouldn't be in the input (set by backend)
		const cleanInput = { ...input } as any;
		delete cleanInput.deletedAt;
		delete cleanInput.updatedAt;
		delete cleanInput.orgOwnerUserId;
		delete cleanInput.createdAt;

		// Verify the user exists and is a BUYER
		const user = await this.userModel.findById(userIdObj).exec();
		if (!user) {
			throw new BadRequestException('User not found.');
		}
		if (user.userRole !== 'BUYER') {
			throw new BadRequestException('Only BUYER users can use this endpoint.');
		}

		const trimStr = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
		const hasBuyerLocation =
			cleanInput.organizationLocation !== undefined && trimStr(cleanInput.organizationLocation) !== '';
		const hasBuyerCountry =
			cleanInput.organizationCountry !== undefined && trimStr(cleanInput.organizationCountry) !== '';

		// Fields to explicitly unset for buyer organizations (provider-specific fields)
		// These fields should NOT exist in buyer organizations
		const fieldsToUnset = [
			'orgTotalProjects',
			'orgResponseTimeAvg',
			'orgSkills',
			'orgAverageRating',
			'orgTotalLikes',
			'orgTotalViews',
			// organizationImage: do not unset — buyer orgs persist a logo URL; $unset + $set caused Mongo path conflicts
			'categoryId',
			'subCategory',
			'organizationHourlyRate',
			'organizationTeamSize',
			'organizationSpecialties',
			'industries',
			'minProjectSize',
			'badges',
			'reviewsCount',
			'organizationWebsiteUrl',
			'organizationEmail',
			'organizationPhoneNumber',
			// orgCountry: do not unset — buyers may set organizationCountry / orgCountry
			'orgCity',
			'orgTaxId',
			'serviceTitle',
			'establishmentYear',
			'bio',
			'avatar',
			'color',
			'flag',
			'socialLinks',
		];

		// Check if the user already has a BUYER organization
		const existingOrg = await this.organizationModel
			.findOne({ orgOwnerUserId: userIdObj, orgType: 'BUYER' })
			.exec();

		if (existingOrg) {
			// UPDATE existing buyer organization - only buyer-relevant fields
			const updateData: any = {};
			if (cleanInput.organizationName) updateData.organizationName = cleanInput.organizationName;
			if (cleanInput.organizationIndustry !== undefined) updateData.organizationIndustry = cleanInput.organizationIndustry;
			if (cleanInput.organizationLocation !== undefined) {
				updateData.organizationLocation = cleanInput.organizationLocation;
			}
			if (cleanInput.organizationCountry !== undefined) {
				updateData.orgCountry = cleanInput.organizationCountry;
				// If the client only sends organizationCountry, keep a single location line in sync
				if (cleanInput.organizationLocation === undefined) {
					updateData.organizationLocation = cleanInput.organizationCountry;
				}
			}
			if (cleanInput.organizationDescription !== undefined) updateData.organizationDescription = cleanInput.organizationDescription;
			if (cleanInput.budgetRange !== undefined) updateData.budgetRange = cleanInput.budgetRange;
			if (cleanInput.organizationImage !== undefined) updateData.organizationImage = cleanInput.organizationImage || null; // Save organizationImage as string

			// Check for unique name conflict (if changing name)
			if (cleanInput.organizationName && cleanInput.organizationName !== existingOrg.organizationName) {
				const nameConflict = await this.organizationModel
					.findOne({ organizationName: cleanInput.organizationName, _id: { $ne: existingOrg._id } })
					.exec();
				if (nameConflict) {
					throw new BadRequestException('Organization with this name already exists.');
				}
			}

			// Always update updatedAt timestamp
			updateData.updatedAt = new Date();

			// Build unset object — never $unset a path we also $set (e.g. organizationImage)
			const unsetData = fieldsToUnset.reduce((acc, field) => ({ ...acc, [field]: '' }), {});
			const unsetFiltered = unsetWithoutSetOverlap(updateData as Record<string, unknown>, unsetData);

			const setPayload = stripMongoOperatorKeys(updateData as Record<string, unknown>) as Record<
				string,
				unknown
			>;

			const updateOp: Record<string, unknown> = { $set: setPayload };
			if (Object.keys(unsetFiltered).length > 0) {
				updateOp.$unset = unsetFiltered;
			}

			const result = await this.organizationModel
				.findByIdAndUpdate(existingOrg._id, updateOp, { new: true })
				.exec();

			if (!result) {
				throw new InternalServerErrorException(Message.UPDATE_FAILED);
			}

			return normalizeOrganizationFields(result.toObject());
		} else {
			// CREATE new buyer organization

			if (!hasBuyerLocation && !hasBuyerCountry) {
				throw new BadRequestException('Provide organizationLocation or organizationCountry.');
			}

			// Check for unique name
			const nameConflict = await this.organizationModel.findOne({ organizationName: cleanInput.organizationName }).exec();
			if (nameConflict) {
				throw new BadRequestException('Organization with this name already exists.');
			}

			// No website URL check needed for buyers (not a buyer field)

			let organizationLocation = '';
			let orgCountry: string | undefined;
			if (hasBuyerLocation && hasBuyerCountry) {
				organizationLocation = trimStr(cleanInput.organizationLocation);
				orgCountry = trimStr(cleanInput.organizationCountry);
			} else if (hasBuyerLocation) {
				organizationLocation = trimStr(cleanInput.organizationLocation);
			} else {
				organizationLocation = trimStr(cleanInput.organizationCountry);
				orgCountry = trimStr(cleanInput.organizationCountry);
			}

			// Clean buyer organization data - only essential fields
			// Structured in proper order: _id, orgType, orgOwnerUserId, organization fields, budgetRange, timestamps
			const orgData: Record<string, unknown> = {
				orgType: 'BUYER',
				orgStatus: OrganizationStatus.ACTIVE,
				orgOwnerUserId: userIdObj,
				organizationName: cleanInput.organizationName,
				organizationIndustry: cleanInput.organizationIndustry,
				organizationLocation,
				organizationDescription: cleanInput.organizationDescription,
				budgetRange: cleanInput.budgetRange || undefined,
				organizationImage: cleanInput.organizationImage || null, // Save organizationImage as string
				// createdAt and updatedAt will be added automatically by Mongoose timestamps
			};
			if (orgCountry !== undefined) {
				orgData.orgCountry = orgCountry;
			}

			try {
				const result = await this.organizationModel.create(orgData);
				
				// Remove provider-specific fields from buyer organization
				const unsetData = fieldsToUnset.reduce((acc, field) => ({ ...acc, [field]: '' }), {});
				const cleanedResult = await this.organizationModel.findByIdAndUpdate(
					result._id,
					{ $unset: unsetData },
					{ new: true }
				).exec();

				// Increment userOrgCount for the creator
				await this.userModel.findByIdAndUpdate(
					userIdObj,
					{ $inc: { userOrgCount: 1 } },
					{ new: true },
				).exec();

				await linkFirstOrganization(this.userModel, userIdObj, result._id);
				return normalizeOrganizationFields(cleanedResult.toObject());
			} catch (err) {
				console.log('Error, createOrUpdateBuyerOrganization:', err.message);
				if (err.code === 11000) {
					const field = Object.keys(err.keyPattern)[0];
					// Handle old index name (orgName) vs new field name (organizationName)
					if (field === 'orgName' || field === 'organizationName') {
						throw new BadRequestException('Organization with this name already exists. Please choose a different name.');
					} else if (field === 'orgTaxId') {
						throw new BadRequestException('Organization with this tax ID already exists.');
					} else if (field === 'organizationWebsiteUrl' || field === 'orgWebsiteUrl') {
						throw new BadRequestException('Organization with this website URL already exists.');
					} else {
						throw new BadRequestException(`Organization with this ${field} already exists.`);
					}
				}
				throw new BadRequestException(err.message || Message.CREATE_FAILED);
			}
		}
	}

	/**
	 * Gets the logged-in buyer's organization.
	 * Uses only the authenticated userId — no orgId argument needed.
	 * Returns null if the buyer has no organization yet.
	 */
	public async getBuyerOrganization(userId: ObjectId): Promise<Organization | null> {
		const userIdObj = shapeIntoMongoObjectId(userId);

		const result = await this.organizationModel
			.aggregate([
				{ $match: { orgOwnerUserId: userIdObj, orgType: 'BUYER' } },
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

		return normalizeOrganizationFields(result[0]);
	}
}
