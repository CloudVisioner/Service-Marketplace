/** GraphQL entry points for job requests, with the role checks. */
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { ServiceRequestService } from './service-request.service';
import { ServiceRequestQueryService } from './service-request-query.service';
import { BuyerServiceRequestService } from './buyer-service-request.service';
import { BuyerDashboardStats, BuyerServiceRequests, ServiceRequest, ServiceRequests } from '../../libs/dto/service-request/service-request';
import { BuyerServiceRequestFilterInput, ServiceRequestInput, ServiceRequestInquiry } from '../../libs/dto/service-request/service-request.input';
import { ServiceRequestUpdate } from '../../libs/dto/service-request/service-request.update';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthUser } from '../auth/decorators/authUser.decorator';
import { UserRole } from '../../libs/enums/user.enum';
import { ServiceRequestStatus } from '../../libs/enums/service-request.enum';
import { ObjectId } from 'mongoose';
import { shapeIntoMongoObjectId } from '../../libs/config';

@Resolver()
export class ServiceRequestResolver {
	constructor(
		private readonly serviceRequestService: ServiceRequestService,
		private readonly serviceRequestQueryService: ServiceRequestQueryService,
		private readonly buyerServiceRequestService: BuyerServiceRequestService,
	) {}

	// =========================================================================
	// EXISTING APIs
	// =========================================================================

	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => ServiceRequest)
	public async createServiceRequest(
		@Args('input') input: ServiceRequestInput,
		@AuthUser('_id') userId: ObjectId,
	): Promise<ServiceRequest> {
		return await this.serviceRequestService.createServiceRequest(userId, input);
	}

	/**
	 * Update a service request.
	 * Only allows editing when request status is DRAFT or OPEN.
	 * Only the buyer who owns the request can edit it.
	 */
	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => ServiceRequest)
	public async updateServiceRequest(
		@Args('input') input: ServiceRequestUpdate,
		@AuthUser('_id') userId: ObjectId,
	): Promise<ServiceRequest> {
		return await this.serviceRequestService.updateServiceRequest(userId, input);
	}

	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Query(() => ServiceRequests)
	public async getMyServiceRequests(
		@Args('input') input: ServiceRequestInquiry,
		@AuthUser('_id') userId: ObjectId,
	): Promise<ServiceRequests> {
		return await this.serviceRequestQueryService.getMyServiceRequests(userId, input);
	}

	@UseGuards(AuthGuard)
	@Query(() => ServiceRequest)
	public async getServiceRequest(
		@Args('requestId') requestId: string,
		@AuthUser('_id') userId: ObjectId | null,
	): Promise<ServiceRequest> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);
		return await this.serviceRequestQueryService.getServiceRequest(userId, requestIdObj);
	}

	@UseGuards(AuthGuard)
	@Query(() => ServiceRequests)
	public async getServiceRequests(
		@Args('input') input: ServiceRequestInquiry,
		@AuthUser('_id') userId: ObjectId,
	): Promise<ServiceRequests> {
		return await this.serviceRequestQueryService.getAllServiceRequests(userId, input);
	}

	@Roles(UserRole.BUYER, UserRole.ADMIN)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => ServiceRequest)
	public async updateServiceRequestStatus(
		@Args('requestId') requestId: string,
		@Args('status', { type: () => ServiceRequestStatus }) status: ServiceRequestStatus,
		@AuthUser('_id') userId: ObjectId,
		@AuthUser('userRole') userRole: string,
	): Promise<ServiceRequest> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);
		return await this.serviceRequestService.updateServiceRequestStatus(requestIdObj, status, userId, userRole);
	}

	// =========================================================================
	// BUYER-SPECIFIC APIs
	// =========================================================================

	/**
	 * Get buyer's service requests with advanced filtering and per-status meta counters.
	 * Frontend usage: "My Service Requests" page.
	 */
	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Query(() => BuyerServiceRequests)
	public async getBuyerServiceRequests(
		@Args('input', { nullable: true }) input: BuyerServiceRequestFilterInput,
		@AuthUser('_id') userId: ObjectId,
	): Promise<BuyerServiceRequests> {
		return await this.buyerServiceRequestService.getBuyerServiceRequests(userId, input || {});
	}

	/**
	 * Get buyer dashboard summary statistics.
	 * Frontend usage: Buyer Dashboard header.
	 */
	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Query(() => BuyerDashboardStats)
	public async getBuyerDashboardStats(
		@AuthUser('_id') userId: ObjectId,
	): Promise<BuyerDashboardStats> {
		return await this.buyerServiceRequestService.getBuyerDashboardStats(userId);
	}
}
