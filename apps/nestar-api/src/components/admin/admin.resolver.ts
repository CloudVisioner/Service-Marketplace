/** GraphQL entry points of the admin panel, plus admin login and the public support form. */
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { limitedLogin, limitedSupport } from '../../libs/security';
import { UseGuards } from '@nestjs/common';
import { ObjectId } from 'mongoose';
import { AdminService } from './admin.service';
import { ArticleService } from './article/article.service';
import { AuditService } from './audit/audit.service';
import { CustomerSupportService } from './customer-support/customer-support.service';
import { ServiceRequestService } from '../service-request/service-request.service';
import { ServiceRequestQueryService } from '../service-request/service-request-query.service';
import { QuoteQueryService } from '../quote/quote-query.service';
import { OrderService } from '../order/order.service';
import { AuthService } from '../auth/auth.service';
import { AuthGuard } from '../auth/guards/auth.guard';
import { AdminGuard } from '../auth/guards/admin.guard';
import { AuthUser } from '../auth/decorators/authUser.decorator';
import { GetAllUsersInput, GetAllOrganizationsInput, GetAllServiceRequestsInput, GetAllQuotesInput, GetAllOrdersInput, ChangeOrderStatusInput, AddOrderAdminNotesInput, GetAllArticlesInput, CreateArticleInput, UpdateArticleInput, GetAuditLogsInput, CreateCSFAQInput, CreateSupportRequestInput, UpdateCSFAQInput, AdminLoginInput, AdminSignupInput, GetAllReviewsInput, HideableContent } from '../../libs/dto/admin/admin.input';
import { GetAllUsersResponse, GetAllOrganizationsResponse, AdminOrganization, GetAllServiceRequestsResponse, GetAllQuotesResponse, GetAllOrdersResponse, GetAllArticlesResponse, Article, GetAuditLogsResponse, CSCenterContent, CSFAQ, SupportRequest, GetSupportRequestsResponse, DashboardStatistics, AdminLoginResponse, SuccessResponse, GetAllReviewsResponse } from '../../libs/dto/admin/admin.output';
import { User } from '../../libs/dto/user/user';
import { ServiceRequest } from '../../libs/dto/service-request/service-request';
import { Quote } from '../../libs/dto/quote/quote';
import { Order } from '../../libs/dto/order/order';
import { AuditAction, AuditTargetType } from '../../libs/enums/admin.enum';
import { createdRange } from '../../libs/created-range';

@Resolver()
export class AdminResolver {
	constructor(
		private readonly adminService: AdminService,
		private readonly articleService: ArticleService,
		private readonly auditService: AuditService,
		private readonly customerSupportService: CustomerSupportService,
		private readonly serviceRequestService: ServiceRequestService,
		private readonly serviceRequestQueryService: ServiceRequestQueryService,
		private readonly quoteQueryService: QuoteQueryService,
		private readonly orderService: OrderService,
		private readonly authService: AuthService,
	) {}

	// ============================================================================
	// AUTHENTICATION
	// ============================================================================

	@Mutation(() => AdminLoginResponse)
	public async adminLogin(@Args('input') input: AdminLoginInput, @Context() ctx: any): Promise<AdminLoginResponse> {
		const user = await limitedLogin('admin', input.userEmail, ctx, () =>
			this.authService.adminLogin(input.userEmail, input.password),
		);
		const token = await this.authService.createUserToken(user);
		return {
			token,
			user: {
				_id: user._id,
				userNick: user.userNick,
				userEmail: user.userEmail,
				role: user.userRole,
				status: user.userStatus,
				createdAt: user.createdAt,
			},
		};
	}

	@Mutation(() => AdminLoginResponse)
	public async adminSignup(@Args('input') input: AdminSignupInput): Promise<AdminLoginResponse> {
		const user = await this.authService.adminSignup(input.userNick, input.userEmail, input.password);
		const token = await this.authService.createUserToken(user);
		return {
			token,
			user: {
				_id: user._id,
				userNick: user.userNick,
				userEmail: user.userEmail,
				role: user.userRole,
				status: user.userStatus,
				createdAt: user.createdAt,
			},
		};
	}

	// ============================================================================
	// USER MANAGEMENT
	// ============================================================================

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetAllUsersResponse)
	public async getAllUsers(@Args('input') input: GetAllUsersInput): Promise<GetAllUsersResponse> {
		return await this.adminService.getAllUsers(input);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => User)
	public async getUserById(@Args('userId') userId: string): Promise<User> {
		return await this.adminService.getUserById(userId);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => User)
	public async suspendUser(
		@Args('userId') userId: string,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<User> {
		return await this.adminService.suspendUser(userId, adminId);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => User)
	public async activateUser(
		@Args('userId') userId: string,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<User> {
		return await this.adminService.activateUser(userId, adminId);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => User)
	public async setUserAdmin(
		@Args('userId') userId: string,
		@Args('makeAdmin') makeAdmin: boolean,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<User> {
		return await this.adminService.setUserAdmin(userId, makeAdmin, adminId);
	}

	// ============================================================================
	// ORGANIZATION MANAGEMENT
	// ============================================================================

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetAllOrganizationsResponse)
	public async getAllOrganizations(@Args('input') input: GetAllOrganizationsInput): Promise<GetAllOrganizationsResponse> {
		return await this.adminService.getAllOrganizations(input);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => AdminOrganization)
	public async suspendOrganization(
		@Args('organizationId') organizationId: string,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<any> {
		return await this.adminService.suspendOrganization(organizationId, adminId);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => AdminOrganization)
	public async activateOrganization(
		@Args('organizationId') organizationId: string,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<any> {
		return await this.adminService.activateOrganization(organizationId, adminId);
	}

	// ============================================================================
	// HIDDEN CONTENT AND REVIEWS
	// ============================================================================

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => SuccessResponse)
	public async setContentHidden(
		@Args('type', { type: () => HideableContent }) type: HideableContent,
		@Args('id') id: string,
		@Args('hidden') hidden: boolean,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<SuccessResponse> {
		return { success: await this.adminService.setContentHidden(type, id, hidden, adminId) };
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetAllReviewsResponse)
	public async getAllReviews(@Args('input') input: GetAllReviewsInput): Promise<GetAllReviewsResponse> {
		return await this.adminService.getAllReviews(input);
	}

	// ============================================================================
	// SERVICE REQUEST MANAGEMENT
	// ============================================================================

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetAllServiceRequestsResponse)
	public async getAllServiceRequests(
		@Args('input') input: GetAllServiceRequestsInput,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<GetAllServiceRequestsResponse> {
		// Convert admin input to service request inquiry format
		const serviceRequestInquiry: any = {
			page: input.page,
			limit: input.limit,
			search: {
				reqStatus: input.search?.reqStatus,
				reqBuyerOrgId: input.search?.buyerOrgId,
				text: input.search?.reqTitle,
			},
		};
		return await this.serviceRequestQueryService.getAllServiceRequests(adminId, serviceRequestInquiry, createdRange(input.search));
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => ServiceRequest)
	public async closeServiceRequest(
		@Args('requestId') requestId: string,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<ServiceRequest> {
		const result: any = await this.serviceRequestService.closeServiceRequestForAdmin(requestId, adminId);
		await this.auditService.logAction(AuditAction.REQUEST_CLOSED, AuditTargetType.SERVICE_REQUEST, result._id, String(result.reqTitle).slice(0, 80), 'Closed by admin', adminId);
		return result;
	}

	// ============================================================================
	// QUOTE MANAGEMENT
	// ============================================================================

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetAllQuotesResponse)
	public async getAllQuotes(@Args('input') input: GetAllQuotesInput): Promise<GetAllQuotesResponse> {
		return await this.quoteQueryService.getAllQuotesForAdmin(input);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => Quote)
	public async getQuoteById(@Args('quoteId') quoteId: string): Promise<Quote> {
		return await this.quoteQueryService.getQuoteByIdForAdmin(quoteId);
	}

	// ============================================================================
	// ORDER MANAGEMENT
	// ============================================================================

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetAllOrdersResponse)
	public async getAllOrders(@Args('input') input: GetAllOrdersInput): Promise<GetAllOrdersResponse> {
		return await this.orderService.getAllOrdersForAdmin(input);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => Order)
	public async changeOrderStatus(
		@Args('input') input: ChangeOrderStatusInput,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<Order> {
		const result: any = await this.orderService.changeOrderStatusForAdmin(
			input.orderId,
			input.orderStatus,
			input.adminNotes,
			adminId,
		);
		await this.auditService.logAction(AuditAction.ORDER_STATUS_CHANGED, AuditTargetType.ORDER, result._id, String(result._id).slice(0, 80), `Status set to ${input.orderStatus}`, adminId);
		return result;
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => Order)
	public async addOrderAdminNotes(
		@Args('input') input: AddOrderAdminNotesInput,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<Order> {
		const result: any = await this.orderService.addOrderAdminNotesForAdmin(input.orderId, input.adminNotes, adminId);
		await this.auditService.logAction(AuditAction.ORDER_NOTES_ADDED, AuditTargetType.ORDER, result._id, String(result._id).slice(0, 80), 'Note added', adminId);
		return result;
	}

	// ============================================================================
	// ARTICLE MANAGEMENT
	// ============================================================================

	/**
	 * Public query: Get all published articles (no auth required)
	 */
	@Query(() => GetAllArticlesResponse)
	public async getPublishedArticles(@Args('input') input: GetAllArticlesInput): Promise<GetAllArticlesResponse> {
		return await this.articleService.getPublishedArticles(input);
	}

	/**
	 * Public query: Get article by slug (no auth required)
	 */
	@Query(() => Article)
	public async getArticleBySlug(@Args('slug') slug: string): Promise<Article> {
		return await this.articleService.getArticleBySlug(slug);
	}

	/**
	 * Admin query: Get all articles including drafts (admin only)
	 */
	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetAllArticlesResponse)
	public async getAllArticles(@Args('input') input: GetAllArticlesInput): Promise<GetAllArticlesResponse> {
		return await this.articleService.getAllArticles(input);
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => Article)
	public async createArticle(
		@Args('input') input: CreateArticleInput,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<Article> {
		const result: any = await this.articleService.createArticle(input, adminId);
		await this.auditService.logAction(AuditAction.ARTICLE_CREATED, AuditTargetType.ARTICLE, result._id, String(result.title).slice(0, 80), 'Article created', adminId);
		return result;
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => Article)
	public async updateArticle(
		@Args('input') input: UpdateArticleInput,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<Article> {
		const result: any = await this.articleService.updateArticle(input, adminId);
		await this.auditService.logAction(AuditAction.ARTICLE_UPDATED, AuditTargetType.ARTICLE, result._id, String(result.title).slice(0, 80), 'Article updated', adminId);
		return result;
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => SuccessResponse)
	public async deleteArticle(
		@Args('articleId') articleId: string,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<SuccessResponse> {
		const article: any = await this.articleService.getArticleById(articleId);
		const result = await this.articleService.deleteArticle(articleId, adminId);
		await this.auditService.logAction(AuditAction.ARTICLE_DELETED, AuditTargetType.ARTICLE, article._id, String(article.title).slice(0, 80), 'Article deleted', adminId);
		return { success: result };
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => Article)
	public async publishArticle(
		@Args('articleId') articleId: string,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<Article> {
		const result: any = await this.articleService.publishArticle(articleId, adminId);
		await this.auditService.logAction(AuditAction.ARTICLE_PUBLISHED, AuditTargetType.ARTICLE, result._id, String(result.title).slice(0, 80), 'Article published', adminId);
		return result;
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => Article)
	public async unpublishArticle(
		@Args('articleId') articleId: string,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<Article> {
		const result: any = await this.articleService.unpublishArticle(articleId, adminId);
		await this.auditService.logAction(AuditAction.ARTICLE_UNPUBLISHED, AuditTargetType.ARTICLE, result._id, String(result.title).slice(0, 80), 'Article unpublished', adminId);
		return result;
	}

	// ============================================================================
	// AUDIT LOGS
	// ============================================================================

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetAuditLogsResponse)
	public async getAuditLogs(@Args('input') input: GetAuditLogsInput): Promise<GetAuditLogsResponse> {
		return await this.auditService.getAuditLogs(input);
	}

	// ============================================================================
	// DASHBOARD STATISTICS
	// ============================================================================

	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => DashboardStatistics)
	public async getDashboardStatistics(): Promise<DashboardStatistics> {
		return await this.adminService.getDashboardStatistics();
	}

	// ============================================================================
	// CUSTOMER SUPPORT CENTER
	// ============================================================================

	/**
	 * Public query: Get CS Center content (used by public page and admin)
	 */
	@Query(() => CSCenterContent)
	public async getCSCenterContent(): Promise<CSCenterContent> {
		return await this.customerSupportService.getCSCenterContent();
	}

	/**
	 * Admin mutation: Create FAQ
	 */
	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => CSFAQ)
	public async createCSFAQ(
		@Args('input') input: CreateCSFAQInput, @AuthUser('_id') adminId: ObjectId): Promise<CSFAQ> {
		const result: any = await this.customerSupportService.createCSFAQ(input);
		await this.auditService.logAction(AuditAction.FAQ_CREATED, AuditTargetType.FAQ, result._id, String(result.question).slice(0, 80), 'FAQ created', adminId);
		return result;
	}

	/**
	 * Admin mutation: Update FAQ
	 */
	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => CSFAQ)
	public async updateCSFAQ(
		@Args('input') input: UpdateCSFAQInput, @AuthUser('_id') adminId: ObjectId): Promise<CSFAQ> {
		const result: any = await this.customerSupportService.updateCSFAQ(input);
		await this.auditService.logAction(AuditAction.FAQ_UPDATED, AuditTargetType.FAQ, result._id, String(result.question).slice(0, 80), 'FAQ updated', adminId);
		return result;
	}

	/**
	 * Admin mutation: Delete FAQ
	 */
	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => CSFAQ)
	public async deleteCSFAQ(
		@Args('faqId') faqId: string, @AuthUser('_id') adminId: ObjectId): Promise<CSFAQ> {
		const result: any = await this.customerSupportService.deleteCSFAQ(faqId);
		await this.auditService.logAction(AuditAction.FAQ_DELETED, AuditTargetType.FAQ, result._id, String(result.question).slice(0, 80), 'FAQ deleted', adminId);
		return result;
	}

	/**
	 * Public mutation: contact form. At most 5 per IP per hour.
	 */
	@Mutation(() => SupportRequest)
	public async createSupportRequest(
		@Args('input') input: CreateSupportRequestInput,
		@Context() ctx: any,
	): Promise<SupportRequest> {
		return await limitedSupport(ctx, () => this.customerSupportService.createSupportRequest(input));
	}

	/**
	 * Admin query: list support requests (newest first)
	 */
	@UseGuards(AuthGuard, AdminGuard)
	@Query(() => GetSupportRequestsResponse)
	public async getSupportRequests(
		@Args('page', { type: () => Int, defaultValue: 1 }) page: number,
		@Args('limit', { type: () => Int, defaultValue: 50 }) limit: number,
	): Promise<GetSupportRequestsResponse> {
		return await this.customerSupportService.getSupportRequests(page, Math.min(Math.max(limit, 1), 100));
	}

	@UseGuards(AuthGuard, AdminGuard)
	@Mutation(() => SupportRequest)
	public async setSupportRequestDone(
		@Args('requestId') requestId: string,
		@Args('done') done: boolean,
		@AuthUser('_id') adminId: ObjectId,
	): Promise<SupportRequest> {
		const result: any = await this.customerSupportService.setSupportRequestDone(requestId, done);
		const action = done ? AuditAction.SUPPORT_DONE : AuditAction.SUPPORT_REOPENED;
		await this.auditService.logAction(action, AuditTargetType.SUPPORT, result._id, result.name, done ? 'Marked as done' : 'Reopened', adminId);
		return result;
	}
}
