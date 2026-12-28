

/**
 * Normalizes organization data to handle old field names and null values
 */
export function normalizeOrganizationData(org: any): any {
	if (!org) return org;

	// Map orgType to organizationType
	if (org.orgType !== undefined && org.orgType !== null) {
		org.organizationType = org.orgType;
	} else if (org.organizationType === undefined) {
		org.organizationType = null; // GraphQL field is nullable
	}

	// Map orgStatus to organizationStatus
	if (org.orgStatus !== undefined && org.orgStatus !== null) {
		org.organizationStatus = org.orgStatus;
	} else if (org.organizationStatus === undefined) {
		org.organizationStatus = null; // GraphQL field is nullable
	}

	// Map orgCountry to organizationCountry
	if (org.orgCountry !== undefined) {
		org.organizationCountry = org.orgCountry;
	}

	// Map organizationEmail to organizationContactEmail
	if (org.organizationEmail !== undefined) {
		org.organizationContactEmail = org.organizationEmail;
	}

	// Map orgLogoImages (array) to organizationImage (string)
	if (!org.organizationImage && org.orgLogoImages) {
		if (Array.isArray(org.orgLogoImages) && org.orgLogoImages.length > 0) {
			org.organizationImage = org.orgLogoImages[0];
		} else if (typeof org.orgLogoImages === 'string') {
			org.organizationImage = org.orgLogoImages;
		}
	}

	return org;
}

/** Adds the buyer company and the person who posted to each job request. Returns new objects on every call. */
export function buyerAndCreatorStages(): any[] {
	return [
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
	];
}

/** Fields that old job records may not have. GraphQL expects null for them, not "missing". */
const NULLABLE_REQUEST_FIELDS = [
	'reqBudgetRange',
	'reqUrgency',
	'reqNewQuotesCount',
	'reqTotalLikes',
	'reqTotalViews',
	'reqTotalQuotes',
	'reqSkillsNeeded',
	'reqAttachments',
	'reqTitle',
	'reqDescription',
	'reqCategory',
	'reqBuyerOrgId',
	'reqStatus',
	'reqDeadline',
	'reqCreatedByUserId',
];

/** Fills missing fields with null and maps old company field names, for job request lists. */
export function normalizeServiceRequest(req: any): any {
	for (const field of NULLABLE_REQUEST_FIELDS) {
		if (req[field] === undefined) req[field] = null;
	}
	if (req.reqBuyerOrgData) {
		req.reqBuyerOrgData = normalizeOrganizationData(req.reqBuyerOrgData);
	}
	return req;
}
