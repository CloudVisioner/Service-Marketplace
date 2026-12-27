import { Field, Int, ObjectType } from '@nestjs/graphql';
import mongoose from 'mongoose';
import { OrganizationType, OrganizationStatus } from '../../enums/organization.enum';
import { Category, SubCategory } from '../../enums/category.enum';
import { User } from '../user/user';
import { TotalCounter } from '../common/common';
import { MeLiked } from '../like/like';

@ObjectType()
export class OrgService {
	@Field(() => String)
	name: string;

	@Field(() => Number, { nullable: true })
	price?: number;

	@Field(() => String, { nullable: true })
	unit?: string;
}

@ObjectType()
export class OrgPortfolioItem {
	@Field(() => String)
	title: string;

	@Field(() => String)
	image: string;
}

/** A review of a completed order. */
@ObjectType()
export class OrgReview {
	@Field(() => Int)
	rating: number;

	@Field(() => String)
	comment: string;

	@Field(() => String, { nullable: true })
	authorName?: string;

	@Field(() => String, { nullable: true })
	projectTitle?: string;

	@Field(() => Date)
	createdAt: Date;
}

@ObjectType()
export class Organization {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => OrganizationType, { nullable: true })
	organizationType?: OrganizationType; // Maps from orgType in DB - Can be null for old records

	@Field(() => OrganizationStatus, { nullable: true })
	organizationStatus?: OrganizationStatus; // Maps from orgStatus in DB - Can be null for old records

	@Field(() => String, { nullable: true })
	organizationCountry?: string; // Maps from orgCountry in DB

	@Field(() => String, { nullable: true })
	orgCountry?: string; // Alias for organizationCountry (for backward compatibility)

	@Field(() => String, { nullable: true })
	orgCity?: string;

	@Field(() => String, { nullable: true })
	organizationWebsiteUrl?: string;

	@Field(() => Int)
	orgTotalProjects: number;

	@Field(() => Number)
	orgResponseTimeAvg: number;

	@Field(() => Boolean, { nullable: true })
	isDemo?: boolean;

	@Field(() => [String])
	orgSkills: string[];

	@Field(() => String)
	orgOwnerUserId: mongoose.ObjectId;

	@Field(() => String)
	organizationName: string;

	@Field(() => String, { nullable: true })
	organizationDescription?: string;

	@Field(() => String, { nullable: true })
	organizationIndustry?: string;

	@Field(() => Number, { nullable: true })
	orgAverageRating?: number; // Calculated: totalRatingValue / reviewCount

	@Field(() => Int, { nullable: true })
	totalRatingValue?: number; // Sum of all ratings

	@Field(() => Int, { nullable: true })
	orgTotalLikes?: number;

	@Field(() => Int, { nullable: true })
	orgTotalViews?: number;

	@Field(() => String, { nullable: true })
	organizationImage?: string; // Single image URL (string, not array)

	@Field(() => String, { nullable: true })
	orgTaxId?: string;

	// Provider marketplace fields
	@Field(() => [Category], { nullable: true })
	categoryId?: Category[]; // Array of categories

	@Field(() => [SubCategory], { nullable: true })
	subCategory?: SubCategory[]; // Array of subcategories

	@Field(() => String, { nullable: true })
	serviceTitle?: string;

	@Field(() => Number, { nullable: true })
	organizationHourlyRate?: number;

	@Field(() => Int, { nullable: true })
	establishmentYear?: number;

	@Field(() => Int, { nullable: true })
	organizationTeamSize?: number;

	@Field(() => [String], { nullable: true })
	organizationSpecialties?: string[];

	@Field(() => [String], { nullable: true })
	industries?: string[];

	@Field(() => Number, { nullable: true })
	minProjectSize?: number;

	@Field(() => String, { nullable: true })
	budgetRange?: string;

	@Field(() => [OrgService], { nullable: true })
	orgServices?: OrgService[];

	@Field(() => [OrgPortfolioItem], { nullable: true })
	orgPortfolio?: OrgPortfolioItem[];

	/** Only filled by getProviderDetail. */
	@Field(() => [OrgReview], { nullable: true })
	orgReviews?: OrgReview[];

	@Field(() => String, { nullable: true })
	bio?: string;

	@Field(() => String, { nullable: true })
	avatar?: string;

	@Field(() => [String], { nullable: true })
	badges?: string[];

	@Field(() => String, { nullable: true })
	color?: string;

	@Field(() => String, { nullable: true })
	organizationLocation?: string;

	@Field(() => String, { nullable: true })
	flag?: string;

	@Field(() => Int, { nullable: true })
	reviewsCount?: number;

	@Field(() => String, { nullable: true })
	organizationEmail?: string;

	@Field(() => String, { nullable: true })
	organizationContactEmail?: string; // Alias for organizationEmail

	@Field(() => String, { nullable: true })
	organizationPhoneNumber?: string;

	@Field(() => String, { nullable: true })
	linkedIn?: string;

	@Field(() => String, { nullable: true })
	twitter?: string;

	@Field(() => String, { nullable: true })
	github?: string;

	@Field(() => Date, { nullable: true })
	deletedAt?: Date;

	@Field(() => Boolean, { nullable: true })
	isFlagged?: boolean;

	@Field(() => Date)
	createdAt: Date;

	@Field(() => Date)
	updatedAt: Date;

	/** from aggregation **/
	@Field(() => User, { nullable: true })
	orgOwnerData?: User;

	@Field(() => [MeLiked], { nullable: true })
	meLiked?: MeLiked[];

	@Field(() => Int, { nullable: true })
	myRating?: number; // Current user's rating (1-5) or null if not rated

	@Field(() => String, { nullable: true })
	myComment?: string;

	@Field(() => Boolean, { nullable: true })
	canRate?: boolean; // the logged-in user may rate or change their rating (getProviderDetail)
}

@ObjectType()
export class Organizations {
	@Field(() => [Organization])
	list: Organization[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}
