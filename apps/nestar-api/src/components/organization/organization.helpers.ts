/** Small helpers shared by the organization services. */
import { Model } from 'mongoose';
import { Organization } from '../../libs/dto/organization/organization';
import { OrganizationType } from '../../libs/enums/organization.enum';
import { currentSandbox } from '../../demo/sandbox-context';

export const isSharedForSandbox = (org: any) => !!currentSandbox() && !!org.isDemo && !org.demoSandboxId;

/** The user's main company (header, avatar, profile). Set once, by every way of creating a company. */
export async function linkFirstOrganization(userModel: Model<any>, userId: any, orgId: any): Promise<void> {
	await userModel.updateOne({ _id: userId, userOrganizationId: null }, { userOrganizationId: orgId }).exec();
}

/**
 * Helper method to safely get orgType from organization object
 * Handles both Document and plain object types from MongoDB
 * @param org - Organization document or plain object
 * @returns OrganizationType or undefined
 */
export function getOrgType(org: any): OrganizationType | undefined {
	// orgType is the database field name, but TypeScript types use organizationType
	// This helper safely accesses the actual DB field
	return org?.orgType as OrganizationType | undefined;
}

/** Drop Mongo operator keys so we never produce `{ field: x, $set: { field: x } }`-style updates. */
export function stripMongoOperatorKeys(obj: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const key of Object.keys(obj)) {
		if (!key.startsWith('$')) {
			out[key] = obj[key];
		}
	}
	return out;
}

/** Same field must not appear in both $set and $unset (Mongo path conflict). */
export function unsetWithoutSetOverlap(
	setDoc: Record<string, unknown>,
	unsetDoc: Record<string, string>,
): Record<string, string> {
	const setKeys = new Set(Object.keys(setDoc));
	return Object.fromEntries(Object.entries(unsetDoc).filter(([k]) => !setKeys.has(k)));
}

/**
 * Normalizes all array fields on an organization document.
 * Ensures every field that GraphQL declares as [Type] is always a proper array,
 * never null/undefined. This prevents "Cannot iterate over null" GraphQL errors
 * that occur when MongoDB aggregation bypasses Mongoose defaults.
 */
export function normalizeOrganizationFields(org: any): any {
	if (!org) return org;

	// Map old field names to new field names (for backward compatibility with old records)
	if (!org.organizationName && org.orgName) {
		org.organizationName = org.orgName;
	}
	if (!org.organizationIndustry && org.orgIndustry) {
		org.organizationIndustry = org.orgIndustry;
	}
	if (!org.organizationLocation && org.location) {
		org.organizationLocation = org.location;
	}
	if (!org.organizationDescription && org.orgDescription) {
		org.organizationDescription = org.orgDescription;
	}
	if (!org.organizationWebsiteUrl && org.orgWebsiteUrl) {
		org.organizationWebsiteUrl = org.orgWebsiteUrl;
	}
	// Map orgLogoImages (array) to organizationImage (string) - take first image if array exists
	if (!org.organizationImage && org.orgLogoImages) {
		if (Array.isArray(org.orgLogoImages) && org.orgLogoImages.length > 0) {
			org.organizationImage = org.orgLogoImages[0]; // Take first image as string
		} else if (typeof org.orgLogoImages === 'string') {
			org.organizationImage = org.orgLogoImages; // Already a string
		}
	}
	if (!org.organizationTeamSize && org.orgTeamSize !== undefined) {
		org.organizationTeamSize = org.orgTeamSize;
	}
	if (!org.organizationSpecialties && org.orgSpecialities) {
		org.organizationSpecialties = org.orgSpecialities;
	}
	if (!org.organizationHourlyRate && org.startingRate !== undefined) {
		org.organizationHourlyRate = org.startingRate;
	}
	if (!org.organizationEmail && org.email) {
		org.organizationEmail = org.email;
	}
	if (!org.organizationPhoneNumber && org.phone) {
		org.organizationPhoneNumber = org.phone;
	}

	// --- Non-nullable array fields (GraphQL schema: [String]!) ---
	// These MUST always be an array; GraphQL will error on null.
	const requiredArrayFields = ['orgSkills']; // organizationImage is now a string, not an array
	for (const field of requiredArrayFields) {
		if (!Array.isArray(org[field])) {
			org[field] = typeof org[field] === 'string' ? [org[field]] : [];
		}
	}

	// --- Nullable array fields (GraphQL schema: [Type] with nullable: true) ---
	// These should be a proper array or null, but never a bare string / number.
	const nullableArrayFields = ['categoryId', 'subCategory', 'industries', 'badges', 'organizationSpecialties'];
	for (const field of nullableArrayFields) {
		if (org[field] !== undefined && org[field] !== null) {
			if (typeof org[field] === 'string') {
				org[field] = [org[field]];
			} else if (!Array.isArray(org[field])) {
				org[field] = [];
			}
		} else {
			// Ensure null rather than undefined (GraphQL handles null fine for nullable fields)
			org[field] = org[field] ?? [];
		}
	}

	// Map organizationEmail to organizationContactEmail for frontend compatibility
	if (org.organizationEmail !== undefined) {
		org.organizationContactEmail = org.organizationEmail;
	}

	// Map orgType to organizationType for frontend compatibility
	if (org.orgType !== undefined && org.orgType !== null) {
		org.organizationType = org.orgType;
	} else if (org.organizationType === undefined) {
		// If neither orgType nor organizationType exists, set to null (GraphQL field is nullable)
		org.organizationType = null;
	}

	// Map orgStatus to organizationStatus for frontend compatibility
	if (org.orgStatus !== undefined && org.orgStatus !== null) {
		org.organizationStatus = org.orgStatus;
	} else if (org.organizationStatus === undefined) {
		// If neither orgStatus nor organizationStatus exists, set to null (GraphQL field is nullable)
		org.organizationStatus = null;
	}

	// Map orgCountry to organizationCountry for frontend compatibility
	if (org.orgCountry !== undefined) {
		org.organizationCountry = org.orgCountry;
	}
	// Also set orgCountry alias for backward compatibility
	if (org.organizationCountry !== undefined && org.orgCountry === undefined) {
		org.orgCountry = org.organizationCountry;
	}

	// Buyer "Location" field: keep organizationLocation and organizationCountry in sync for clients that only send/read one
	const loc = org.organizationLocation;
	const ctry = org.organizationCountry;
	const locEmpty = loc === undefined || loc === null || String(loc).trim() === '';
	const ctryEmpty = ctry === undefined || ctry === null || String(ctry).trim() === '';
	if (locEmpty && !ctryEmpty) {
		org.organizationLocation = String(ctry).trim();
	}
	if (ctryEmpty && !locEmpty) {
		org.organizationCountry = String(loc).trim();
	}

	// Ensure required non-nullable fields have values (for old records)
	if (!org.organizationName) {
		org.organizationName = org.orgName || '';
	}

	// Ensure non-nullable numeric fields have default values (prevent null errors)
	if (org.orgTotalProjects === undefined || org.orgTotalProjects === null) {
		org.orgTotalProjects = 0;
	} else {
		org.orgTotalProjects = typeof org.orgTotalProjects === 'number' ? org.orgTotalProjects : 0;
	}

	if (org.orgResponseTimeAvg === undefined || org.orgResponseTimeAvg === null) {
		org.orgResponseTimeAvg = 0;
	} else {
		org.orgResponseTimeAvg = typeof org.orgResponseTimeAvg === 'number' ? org.orgResponseTimeAvg : 0;
	}

	// Handle nullable rating/likes/views fields - ensure they're numbers or null
	if (org.orgAverageRating === undefined || org.orgAverageRating === null) {
		org.orgAverageRating = null;
	} else {
		org.orgAverageRating = typeof org.orgAverageRating === 'number' ? org.orgAverageRating : 0;
	}

	// Handle totalRatingValue
	if (org.totalRatingValue === undefined || org.totalRatingValue === null) {
		org.totalRatingValue = 0;
	} else {
		org.totalRatingValue = typeof org.totalRatingValue === 'number' ? org.totalRatingValue : 0;
	}

	if (org.orgTotalLikes === undefined || org.orgTotalLikes === null) {
		org.orgTotalLikes = null;
	} else {
		org.orgTotalLikes = typeof org.orgTotalLikes === 'number' ? org.orgTotalLikes : 0;
	}

	if (org.orgTotalViews === undefined || org.orgTotalViews === null) {
		org.orgTotalViews = null;
	} else {
		org.orgTotalViews = typeof org.orgTotalViews === 'number' ? org.orgTotalViews : 0;
	}

	return org;
}

/** Adds the owner account to each company as orgOwnerData. Returns new objects on every call. */
export function ownerLookupStages(): any[] {
	return [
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
	];
}
