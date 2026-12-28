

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
