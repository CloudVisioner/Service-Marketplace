import { Field, InputType, Int, registerEnumType } from '@nestjs/graphql';
import { IsNotEmpty, IsOptional, Min, Max, IsEmail, IsEnum, IsDateString, IsIn, MaxLength, MinLength } from 'class-validator';
import { IsPersonName } from '../../names';
import { UserRole, UserStatus } from '../../enums/user.enum';
import { OrganizationStatus } from '../../enums/organization.enum';
import { ServiceRequestStatus } from '../../enums/service-request.enum';
import { QuoteStatus } from '../../enums/quote.enum';
import { OrderStatus } from '../../enums/order.enum';
import { ArticleStatus } from '../../enums/admin.enum';

// ============================================================================
// USER MANAGEMENT INPUTS
// ============================================================================

@InputType()
export class GetAllUsersSearch {
	@IsOptional()
	@IsEnum(UserRole)
	@Field(() => UserRole, { nullable: true })
	userRole?: UserRole;

	@IsOptional()
	@IsEnum(UserStatus)
	@Field(() => UserStatus, { nullable: true })
	userStatus?: UserStatus;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtFrom?: Date;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtTo?: Date;

	@IsOptional()
	@MaxLength(100)
	@Field(() => String, { nullable: true })
	text?: string;
}

@InputType()
export class GetAllUsersInput {
	@IsNotEmpty()
	@Min(1)
	@Field(() => Int)
	page: number;

	@IsNotEmpty()
	@Min(1)
	@Max(100)
	@Field(() => Int)
	limit: number;

	@IsOptional()
	@Field(() => GetAllUsersSearch, { nullable: true })
	search?: GetAllUsersSearch;
}

// ============================================================================
// ORGANIZATION MANAGEMENT INPUTS
// ============================================================================

@InputType()
export class GetAllOrganizationsSearch {
	@IsOptional()
	@Field(() => String, { nullable: true })
	organizationName?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	organizationType?: 'BUYER' | 'PROVIDER';

	@IsOptional()
	@IsEnum(OrganizationStatus)
	@Field(() => OrganizationStatus, { nullable: true })
	organizationStatus?: OrganizationStatus;

	@IsOptional()
	@Field(() => String, { nullable: true })
	organizationCountry?: string;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtFrom?: Date;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtTo?: Date;
}

@InputType()
export class GetAllOrganizationsInput {
	@IsNotEmpty()
	@Min(1)
	@Field(() => Int)
	page: number;

	@IsNotEmpty()
	@Min(1)
	@Max(100)
	@Field(() => Int)
	limit: number;

	@IsOptional()
	@Field(() => GetAllOrganizationsSearch, { nullable: true })
	search?: GetAllOrganizationsSearch;
}

// ============================================================================
// SERVICE REQUEST MANAGEMENT INPUTS
// ============================================================================

@InputType()
export class GetAllServiceRequestsSearch {
	@IsOptional()
	@Field(() => String, { nullable: true })
	reqTitle?: string;

	@IsOptional()
	@IsEnum(ServiceRequestStatus)
	@Field(() => ServiceRequestStatus, { nullable: true })
	reqStatus?: ServiceRequestStatus;

	@IsOptional()
	@Field(() => String, { nullable: true })
	buyerOrgId?: string;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtFrom?: Date;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtTo?: Date;
}

@InputType()
export class GetAllServiceRequestsInput {
	@IsNotEmpty()
	@Min(1)
	@Field(() => Int)
	page: number;

	@IsNotEmpty()
	@Min(1)
	@Max(100)
	@Field(() => Int)
	limit: number;

	@IsOptional()
	@Field(() => GetAllServiceRequestsSearch, { nullable: true })
	search?: GetAllServiceRequestsSearch;
}

// ============================================================================
// QUOTE MANAGEMENT INPUTS
// ============================================================================

@InputType()
export class GetAllQuotesSearch {
	@IsOptional()
	@IsEnum(QuoteStatus)
	@Field(() => QuoteStatus, { nullable: true })
	quoteStatus?: QuoteStatus;

	@IsOptional()
	@Field(() => Int, { nullable: true })
	amountMin?: number;

	@IsOptional()
	@Field(() => Int, { nullable: true })
	amountMax?: number;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtFrom?: Date;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtTo?: Date;

	@IsOptional()
	@MaxLength(100)
	@Field(() => String, { nullable: true })
	text?: string;
}

@InputType()
export class GetAllQuotesInput {
	@IsNotEmpty()
	@Min(1)
	@Field(() => Int)
	page: number;

	@IsNotEmpty()
	@Min(1)
	@Max(100)
	@Field(() => Int)
	limit: number;

	@IsOptional()
	@Field(() => GetAllQuotesSearch, { nullable: true })
	search?: GetAllQuotesSearch;
}

// ============================================================================
// ORDER MANAGEMENT INPUTS
// ============================================================================

@InputType()
export class GetAllOrdersSearch {
	@IsOptional()
	@IsEnum(OrderStatus)
	@Field(() => OrderStatus, { nullable: true })
	orderStatus?: OrderStatus;

	@IsOptional()
	@Field(() => Int, { nullable: true })
	amountMin?: number;

	@IsOptional()
	@Field(() => Int, { nullable: true })
	amountMax?: number;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtFrom?: Date;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtTo?: Date;

	@IsOptional()
	@MaxLength(100)
	@Field(() => String, { nullable: true })
	text?: string;
}

@InputType()
export class GetAllOrdersInput {
	@IsNotEmpty()
	@Min(1)
	@Field(() => Int)
	page: number;

	@IsNotEmpty()
	@Min(1)
	@Max(100)
	@Field(() => Int)
	limit: number;

	@IsOptional()
	@Field(() => GetAllOrdersSearch, { nullable: true })
	search?: GetAllOrdersSearch;
}

@InputType()
export class ChangeOrderStatusInput {
	@IsNotEmpty()
	@Field(() => String)
	orderId: string;

	@IsNotEmpty()
	@IsEnum(OrderStatus)
	@Field(() => OrderStatus)
	orderStatus: OrderStatus;

	@IsOptional()
	@Field(() => String, { nullable: true })
	adminNotes?: string;
}

@InputType()
export class AddOrderAdminNotesInput {
	@IsNotEmpty()
	@Field(() => String)
	orderId: string;

	@IsNotEmpty()
	@Field(() => String)
	adminNotes: string;
}

// ============================================================================
// ARTICLE MANAGEMENT INPUTS
// ============================================================================

@InputType()
export class GetAllArticlesSearch {
	@IsOptional()
	@Field(() => String, { nullable: true })
	title?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	slug?: string;

	@IsOptional()
	@IsEnum(ArticleStatus)
	@Field(() => ArticleStatus, { nullable: true })
	status?: ArticleStatus;

	@IsOptional()
	@Field(() => [String], { nullable: true })
	tags?: string[];

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtFrom?: Date;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	createdAtTo?: Date;
}

@InputType()
export class GetAllArticlesInput {
	@IsNotEmpty()
	@Min(1)
	@Field(() => Int)
	page: number;

	@IsNotEmpty()
	@Min(1)
	@Max(100)
	@Field(() => Int)
	limit: number;

	@IsOptional()
	@Field(() => GetAllArticlesSearch, { nullable: true })
	search?: GetAllArticlesSearch;
}

@InputType()
export class CreateArticleInput {
	@IsNotEmpty()
	@Field(() => String)
	title: string;

	@IsNotEmpty()
	@Field(() => String)
	slug: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	shortDescription?: string;

	@IsNotEmpty()
	@Field(() => String)
	body: string; // HTML content

	@IsOptional()
	@Field(() => String, { nullable: true })
	thumbnail?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	articleCoverImage?: string;

	@IsOptional()
	@Field(() => [String], { nullable: true })
	tags?: string[];

	@IsNotEmpty()
	@IsEnum(ArticleStatus)
	@Field(() => ArticleStatus)
	status: ArticleStatus;

	@IsOptional()
	@Field(() => Date, { nullable: true })
	publishedAt?: Date;
}

@InputType()
export class UpdateArticleInput {
	@IsNotEmpty()
	@Field(() => String)
	articleId: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	title?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	slug?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	shortDescription?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	body?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	thumbnail?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	articleCoverImage?: string;

	@IsOptional()
	@Field(() => [String], { nullable: true })
	tags?: string[];

	@IsOptional()
	@IsEnum(ArticleStatus)
	@Field(() => ArticleStatus, { nullable: true })
	status?: ArticleStatus;

	@IsOptional()
	@Field(() => Date, { nullable: true })
	publishedAt?: Date;
}

// ============================================================================
// AUDIT LOG INPUTS
// ============================================================================

@InputType()
export class GetAuditLogsSearch {
	@IsOptional()
	@Field(() => String, { nullable: true })
	action?: string; // AuditAction enum as string

	@IsOptional()
	@Field(() => String, { nullable: true })
	adminUserId?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	targetType?: string; // AuditTargetType enum as string

	@IsOptional()
	@Field(() => String, { nullable: true })
	targetId?: string;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	timestampFrom?: Date;

	@IsOptional()
	@IsDateString()
	@Field(() => Date, { nullable: true })
	timestampTo?: Date;
}

@InputType()
export class GetAuditLogsInput {
	@IsNotEmpty()
	@Min(1)
	@Field(() => Int)
	page: number;

	@IsNotEmpty()
	@Min(1)
	@Max(100)
	@Field(() => Int)
	limit: number;

	@IsOptional()
	@Field(() => GetAuditLogsSearch, { nullable: true })
	search?: GetAuditLogsSearch;
}

@InputType()
export class CreateCSFAQInput {
	@IsNotEmpty()
	@Field(() => String)
	question: string;

	@IsNotEmpty()
	@Field(() => String)
	answer: string;

	@IsNotEmpty()
	@Field(() => String)
	category: string;

	@IsNotEmpty()
	@Field(() => Int)
	order: number;
}

@InputType()
export class UpdateCSFAQInput {
	@IsNotEmpty()
	@Field(() => String)
	faqId: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	question?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	answer?: string;

	@IsOptional()
	@Field(() => String, { nullable: true })
	category?: string;

	@IsOptional()
	@Field(() => Int, { nullable: true })
	order?: number;
}

// ============================================================================
// ADMIN AUTH INPUTS
// ============================================================================

@InputType()
export class AdminLoginInput {
	@IsNotEmpty()
	@IsEmail()
	@Field(() => String)
	userEmail: string;

	@IsNotEmpty()
	@Field(() => String)
	password: string;
}

@InputType()
export class AdminSignupInput {
	@IsNotEmpty()
	@IsPersonName()
	@Field(() => String)
	userNick: string;

	@IsNotEmpty()
	@IsEmail()
	@Field(() => String)
	userEmail: string;

	@IsNotEmpty()
	@Field(() => String)
	password: string;
}

// ============================================================================
// SUPPORT REQUESTS (public contact form)
// ============================================================================

export const SUPPORT_TOPICS = ['Buying', 'Providing', 'Account', 'Something is broken', 'Other'];

@InputType()
export class CreateSupportRequestInput {
	@IsNotEmpty()
	@MaxLength(100)
	@Field(() => String)
	name: string;

	@IsNotEmpty()
	@IsEmail()
	@MaxLength(200)
	@Field(() => String)
	email: string;

	@IsNotEmpty()
	@IsIn(SUPPORT_TOPICS)
	@Field(() => String)
	topic: string;

	@IsNotEmpty()
	@MinLength(10)
	@MaxLength(2000)
	@Field(() => String)
	message: string;
}

// ============================================================================
// REVIEWS AND HIDDEN CONTENT
// ============================================================================

export enum HideableContent {
	REQUEST = 'REQUEST',
	QUOTE = 'QUOTE',
	REVIEW = 'REVIEW',
}
registerEnumType(HideableContent, { name: 'HideableContent' });

@InputType()
export class GetAllReviewsInput {
	@IsNotEmpty()
	@Min(1)
	@Field(() => Int)
	page: number;

	@IsNotEmpty()
	@Min(1)
	@Max(100)
	@Field(() => Int)
	limit: number;

	@IsOptional()
	@MaxLength(100)
	@Field(() => String, { nullable: true })
	text?: string;
}
