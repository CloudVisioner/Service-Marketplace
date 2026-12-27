import { Field, Int, ObjectType } from '@nestjs/graphql';
import mongoose from 'mongoose';
import { OrganizationStatus } from '../../enums/organization.enum';
import { ArticleStatus, AuditAction, AuditTargetType } from '../../enums/admin.enum';
import { TotalCounter } from '../common/common';
import { User } from '../user/user';
import { ServiceRequest } from '../service-request/service-request';
import { Quote } from '../quote/quote';
import { Order } from '../order/order';

// ============================================================================
// USER MANAGEMENT OUTPUTS
// ============================================================================

@ObjectType()
export class GetAllUsersResponse {
	@Field(() => [User])
	list: User[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}

// ============================================================================
// ORGANIZATION MANAGEMENT OUTPUTS
// ============================================================================

@ObjectType()
export class AdminOrganization {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => String)
	organizationName: string;

	@Field(() => String, { nullable: true })
	organizationType?: string; // 'BUYER' | 'PROVIDER'

	@Field(() => OrganizationStatus, { nullable: true })
	organizationStatus?: OrganizationStatus;

	@Field(() => String, { nullable: true })
	organizationCountry?: string;

	@Field(() => String, { nullable: true })
	organizationIndustry?: string;

	@Field(() => String, { nullable: true })
	organizationDescription?: string;

	@Field(() => String, { nullable: true })
	organizationImage?: string;

	@Field(() => String, { nullable: true })
	organizationWebsite?: string;

	@Field(() => Date)
	createdAt: Date;

	@Field(() => Date)
	updatedAt: Date;

	@Field(() => Int, { nullable: true })
	memberCount?: number;

	@Field(() => Int, { nullable: true })
	requestCount?: number; // For buyer orgs

	@Field(() => Int, { nullable: true })
	quoteCount?: number; // For provider orgs

	@Field(() => Int, { nullable: true })
	orderCount?: number; // Bought or sold

	@Field(() => Boolean, { nullable: true })
	isDemo?: boolean;
}

@ObjectType()
export class GetAllOrganizationsResponse {
	@Field(() => [AdminOrganization])
	list: AdminOrganization[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}

// ============================================================================
// SERVICE REQUEST MANAGEMENT OUTPUTS
// ============================================================================

@ObjectType()
export class GetAllServiceRequestsResponse {
	@Field(() => [ServiceRequest])
	list: ServiceRequest[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}

// ============================================================================
// QUOTE MANAGEMENT OUTPUTS
// ============================================================================

@ObjectType()
export class GetAllQuotesResponse {
	@Field(() => [Quote])
	list: Quote[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}

// ============================================================================
// ORDER MANAGEMENT OUTPUTS
// ============================================================================

@ObjectType()
export class GetAllOrdersResponse {
	@Field(() => [Order])
	list: Order[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}

// ============================================================================
// ARTICLE MANAGEMENT OUTPUTS
// ============================================================================

@ObjectType()
export class Article {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => String)
	title: string;

	@Field(() => String)
	slug: string;

	@Field(() => String, { nullable: true })
	shortDescription?: string;

	@Field(() => String)
	body: string; // HTML content

	@Field(() => String, { nullable: true })
	thumbnail?: string;

	@Field(() => String, { nullable: true })
	articleCoverImage?: string;

	@Field(() => [String])
	tags: string[];

	@Field(() => ArticleStatus)
	status: ArticleStatus;

	@Field(() => Date, { nullable: true })
	publishedAt?: Date;

	@Field(() => Date)
	createdAt: Date;

	@Field(() => Date)
	updatedAt: Date;

	@Field(() => String)
	createdBy: mongoose.ObjectId;

	@Field(() => String, { nullable: true })
	updatedBy?: mongoose.ObjectId;
}

@ObjectType()
export class GetAllArticlesResponse {
	@Field(() => [Article])
	list: Article[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}

// ============================================================================
// AUDIT LOG OUTPUTS
// ============================================================================

@ObjectType()
export class AuditLog {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => Date)
	timestamp: Date;

	@Field(() => String)
	adminUserId: mongoose.ObjectId;

	@Field(() => User, { nullable: true })
	adminUser?: User;

	@Field(() => AuditAction)
	action: AuditAction;

	@Field(() => AuditTargetType)
	targetType: AuditTargetType;

	@Field(() => String)
	targetId: mongoose.ObjectId;

	@Field(() => String)
	targetName: string;

	@Field(() => String)
	details: string;

	@Field(() => String, { nullable: true })
	metadata?: string; // JSON string
}

@ObjectType()
export class GetAuditLogsResponse {
	@Field(() => [AuditLog])
	list: AuditLog[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}

@ObjectType()
export class AdminUser {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => String)
	userNick: string;

	@Field(() => String)
	userEmail: string;

	@Field(() => String)
	role: string;

	@Field(() => String)
	status: string;

	@Field(() => Date)
	createdAt: Date;
}

@ObjectType()
export class AdminLoginResponse {
	@Field(() => String)
	token: string;

	@Field(() => AdminUser)
	user: AdminUser;
}

// ============================================================================
// CUSTOMER SUPPORT CENTER OUTPUTS
// ============================================================================

@ObjectType()
export class CSQuickAccessCard {
	@Field(() => String)
	title: string;

	@Field(() => String)
	description: string;

	@Field(() => String)
	icon: string;

	@Field(() => String)
	link: string;

	@Field(() => String)
	color: string;
}

@ObjectType()
export class CSContactMethod {
	@Field(() => String)
	type: string;

	@Field(() => String)
	label: string;

	@Field(() => String)
	value: string;

	@Field(() => String)
	availability: string;

	@Field(() => String)
	icon: string;
}

@ObjectType()
export class CSFAQ {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => String)
	question: string;

	@Field(() => String)
	answer: string;

	@Field(() => String)
	category: string;

	@Field(() => Int)
	order: number;

	@Field(() => Date)
	createdAt: Date;

	@Field(() => Date)
	updatedAt: Date;
}

@ObjectType()
export class CSCenterContent {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => String, { nullable: true })
	heroTitle?: string;

	@Field(() => String, { nullable: true })
	heroDescription?: string;

	@Field(() => String, { nullable: true })
	heroImage?: string;

	@Field(() => [CSQuickAccessCard], { nullable: true })
	quickAccessCards?: CSQuickAccessCard[];

	@Field(() => [CSContactMethod], { nullable: true })
	contactMethods?: CSContactMethod[];

	@Field(() => [CSFAQ], { nullable: true })
	faqs?: CSFAQ[];

	@Field(() => Date, { nullable: true })
	updatedAt?: Date;

	@Field(() => String, { nullable: true })
	updatedBy?: mongoose.ObjectId;
}

@ObjectType()
export class DashboardStatistics {
	@Field(() => Int)
	buyers: number;

	@Field(() => Int)
	providers: number;

	@Field(() => Int)
	newUsersWeek: number;

	@Field(() => Int)
	requestsTotal: number;

	@Field(() => Int)
	requestsWeek: number;

	@Field(() => Int)
	ordersTotal: number;

	@Field(() => Int)
	ordersWeek: number;

	@Field(() => Int)
	openMessages: number;

	@Field(() => Int)
	activeDemos: number;

	@Field(() => [ServiceRequest], { nullable: true })
	recentServiceRequests?: ServiceRequest[];

	@Field(() => [Order], { nullable: true })
	recentOrders?: Order[];
}

// ============================================================================
// REVIEWS
// ============================================================================

@ObjectType()
export class AdminReview {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => Int)
	rating: number;

	@Field(() => String, { nullable: true })
	comment?: string;

	@Field(() => String, { nullable: true })
	organizationName?: string;

	@Field(() => String, { nullable: true })
	authorNick?: string;

	@Field(() => Boolean, { nullable: true })
	isHidden?: boolean;

	@Field(() => Boolean, { nullable: true })
	isDemo?: boolean;

	@Field(() => Date)
	createdAt: Date;
}

@ObjectType()
export class GetAllReviewsResponse {
	@Field(() => [AdminReview])
	list: AdminReview[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}

// ============================================================================
// SUCCESS RESPONSE
// ============================================================================

@ObjectType()
export class SuccessResponse {
	@Field(() => Boolean)
	success: boolean;
}

// ============================================================================
// SUPPORT REQUESTS
// ============================================================================

@ObjectType()
export class SupportRequest {
	@Field(() => String)
	_id: mongoose.ObjectId;

	@Field(() => String)
	name: string;

	@Field(() => String)
	email: string;

	@Field(() => String)
	topic: string;

	@Field(() => String)
	message: string;

	@Field(() => String)
	status: string;

	@Field(() => Date)
	createdAt: Date;
}

@ObjectType()
export class GetSupportRequestsResponse {
	@Field(() => [SupportRequest])
	list: SupportRequest[];

	@Field(() => [TotalCounter], { nullable: true })
	metaCounter: TotalCounter[];
}
