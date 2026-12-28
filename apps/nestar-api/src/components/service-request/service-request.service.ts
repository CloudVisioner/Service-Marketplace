/** Buyer job requests: create, edit and change status. */
import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { ServiceRequest } from '../../libs/dto/service-request/service-request';
import { ServiceRequestInput } from '../../libs/dto/service-request/service-request.input';
import { ServiceRequestUpdate } from '../../libs/dto/service-request/service-request.update';
import { ServiceRequestStatus, Urgency } from '../../libs/enums/service-request.enum';
import { Message } from '../../libs/enums/common.enum';
import { T } from '../../libs/types/common';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { assertValidDeadline } from './deadline';
import { assertValidCategory } from './category';
import { NotificationService } from '../notification/notification.service';
import { NotificationType } from '../../libs/enums/notification.enum';
import { jobVisibilityFilter, loadViewer } from './service-request-access';

@Injectable()
export class ServiceRequestService {
	constructor(
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<ServiceRequest>,
		@InjectModel('Organization') private organizationModel: Model<any>,
		@InjectModel('User') private userModel: Model<any>,
		private notificationService: NotificationService,
		@InjectModel('Quote') private quoteModel: Model<any>,
	) {}

	/**
	 * A buyer posts a request (draft or published) for a company they own.
	 * Two open requests of one company cannot have the same title.
	 */
	public async createServiceRequest(userId: ObjectId, input: ServiceRequestInput): Promise<ServiceRequest> {
		try {
			// Rule: Only BUYER users can create service requests
			const user = await this.userModel.findById(userId).exec();
			if (!user) {
				throw new BadRequestException('User not found.');
			}

			if (user.userRole !== 'BUYER') {
				throw new BadRequestException('Only BUYER users can create service requests.');
			}

			// Verify the specific buyer organization exists and user owns it
			const orgIdObj = shapeIntoMongoObjectId(input.reqBuyerOrgId);
			const org = await this.organizationModel.findById(orgIdObj).exec();

			if (!org) {
				throw new BadRequestException('Organization not found.');
			}

			// Verify user owns the SPECIFIC organization they're trying to use
			const orgOwnerId = shapeIntoMongoObjectId(org.orgOwnerUserId);
			const userIdObj = shapeIntoMongoObjectId(userId);
			if (!orgOwnerId.equals(userIdObj)) {
				throw new BadRequestException(
					'You do not own this organization. You can only create service requests for organizations you own.',
				);
			}

			// Rule: Only BUYER organizations can create service requests
			if (org.orgType !== 'BUYER') {
				throw new BadRequestException('Only BUYER organizations can create service requests.');
			}

			// Check for duplicate service request: one company cannot have two open requests with the same title
			// Escape special regex characters in the title
			if (input.reqStatus === ServiceRequestStatus.OPEN) await this.assertNoOpenTitle(orgIdObj, input.reqTitle);

			assertValidDeadline(input.reqDeadline);
			assertValidCategory(input.reqCategory, input.reqSubCategory);
			if (input.reqStatus && ![ServiceRequestStatus.DRAFT, ServiceRequestStatus.OPEN].includes(input.reqStatus)) {
				throw new BadRequestException('A new request can only be saved as a draft or published.');
			}

			const serviceRequestData = {
				reqTitle: input.reqTitle,
				reqDescription: input.reqDescription,
				reqBuyerOrgId: orgIdObj,
				reqStatus: input.reqStatus || ServiceRequestStatus.DRAFT,
				reqCategory: input.reqCategory,
				reqSubCategory: input.reqSubCategory || null,
				reqBudgetRange: input.reqBudgetRange,
				reqDeadline: input.reqDeadline,
				reqUrgency: input.reqUrgency || Urgency.NORMAL,
				reqSkillsNeeded: input.reqSkillsNeeded || [],
				reqAttachments: input.reqAttachments || [],
				reqCreatedByUserId: userIdObj,
				reqTotalLikes: 0,
				reqTotalViews: 0,
				reqTotalQuotes: 0,
				reqNewQuotesCount: 0,
				...(user.isDemo && { isDemo: true }),
			};

			const result = await this.serviceRequestModel.create(serviceRequestData);

			// Increment userTotalServiceRequests counter for the creator
			await this.userModel.findByIdAndUpdate(
				userIdObj,
				{ $inc: { userTotalServiceRequests: 1 } },
				{ new: true },
			).exec();

			return result;
		} catch (err) {
			console.log('Error, ServiceRequestService.createServiceRequest:', err.message);
			if (err instanceof BadRequestException) throw err;
			throw new BadRequestException(Message.CREATE_FAILED);
		}
	}

	/**
	 * Update a service request.
	 * Only allows editing when request status is DRAFT or OPEN.
	 * Only the buyer who owns the request can edit it.
	 */
	public async updateServiceRequest(userId: ObjectId, input: ServiceRequestUpdate): Promise<ServiceRequest> {
		try {
			const requestIdObj = shapeIntoMongoObjectId(input._id);
			const userIdObj = shapeIntoMongoObjectId(userId);

			// Only a BUYER, and only a job of their own company. Another buyer's job looks the same as a missing one.
			const viewer = await loadViewer(this.userModel, userIdObj);
			const serviceRequest = await this.serviceRequestModel
				.findOne({ _id: requestIdObj, reqBuyerOrgId: { $in: viewer.kind === 'BUYER' ? viewer.orgIds : [] } })
				.exec();
			if (!serviceRequest) {
				throw new NotFoundException(Message.REQUEST_NOT_FOUND);
			}

			const editableStatuses = [ServiceRequestStatus.DRAFT, ServiceRequestStatus.OPEN];
			if (!editableStatuses.includes(serviceRequest.reqStatus)) {
				const why = serviceRequest.reqStatus === ServiceRequestStatus.ACTIVE ? 'already in progress' : `already ${serviceRequest.reqStatus.toLowerCase()}`;
				throw new BadRequestException(`This request can't be edited (it's ${why}).`);
			}

			// Build update object with only provided fields
			const updateData: T = {};

			if (input.reqTitle !== undefined) {
				if (input.reqTitle !== serviceRequest.reqTitle && serviceRequest.reqStatus === ServiceRequestStatus.OPEN) {
					await this.assertNoOpenTitle(serviceRequest.reqBuyerOrgId, input.reqTitle, requestIdObj);
				}
				updateData.reqTitle = input.reqTitle;
			}

			if (input.reqDescription !== undefined) {
				updateData.reqDescription = input.reqDescription;
			}

			if (input.reqCategory !== undefined) {
				updateData.reqCategory = input.reqCategory;
			}

			if (input.reqSubCategory !== undefined) {
				updateData.reqSubCategory = input.reqSubCategory;
			}

			if (input.reqCategory !== undefined || input.reqSubCategory !== undefined) {
				const subCategory = input.reqSubCategory !== undefined ? input.reqSubCategory : serviceRequest.reqSubCategory;
				assertValidCategory(input.reqCategory ?? serviceRequest.reqCategory, subCategory);
			}

			if (input.reqBudgetRange !== undefined) {
				updateData.reqBudgetRange = input.reqBudgetRange;
			}

			if (input.reqDeadline !== undefined) {
				assertValidDeadline(input.reqDeadline);
				updateData.reqDeadline = input.reqDeadline;
			}

			if (input.reqUrgency !== undefined) {
				updateData.reqUrgency = input.reqUrgency;
			}

			if (input.reqSkillsNeeded !== undefined) {
				updateData.reqSkillsNeeded = input.reqSkillsNeeded;
			}

			if (input.reqAttachments !== undefined) {
				updateData.reqAttachments = input.reqAttachments;
			}

			// If no fields to update, return the existing request
			if (Object.keys(updateData).length === 0) {
				return serviceRequest;
			}

			// Update the service request
			const updatedRequest = await this.serviceRequestModel
				.findByIdAndUpdate(requestIdObj, updateData, { new: true })
				.exec();

			if (!updatedRequest) {
				throw new InternalServerErrorException(Message.UPDATE_FAILED);
			}

			return updatedRequest;
		} catch (err) {
			console.log('Error, ServiceRequestService.updateServiceRequest:', err.message);
			if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
			throw new BadRequestException(Message.UPDATE_FAILED);
		}
	}

	/**
	 * Changes a request status. A buyer may only publish or cancel a draft, cancel an open request,
	 * or close a completed one; an ACTIVE request is finished through its order. Admins may set any status.
	 */
	public async updateServiceRequestStatus(
		requestId: ObjectId,
		status: ServiceRequestStatus,
		userId: ObjectId,
		userRole: string,
	): Promise<ServiceRequest> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);

		// A buyer may change only jobs of their own organization. Others answer "not found" (same as a missing job).
		const viewer = await loadViewer(this.userModel, userId);
		const serviceRequest = await this.serviceRequestModel
			.findOne({ $and: [await jobVisibilityFilter(viewer, this.quoteModel), { _id: requestIdObj }] })
			.exec();
		if (!serviceRequest) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}

		const currentStatus = serviceRequest.reqStatus;
		if (status === ServiceRequestStatus.OPEN && currentStatus === ServiceRequestStatus.DRAFT) {
			await this.assertNoOpenTitle(serviceRequest.reqBuyerOrgId, serviceRequest.reqTitle, requestIdObj);
		}

		// Validate status transitions based on lifecycle
		if (userRole === 'BUYER') {
			if (viewer.kind !== 'BUYER') {
				throw new NotFoundException(Message.NO_DATA_FOUND);
			}

			// Enforce lifecycle transitions for BUYER
			// Valid transitions:
			// OPEN → ACTIVE (handled automatically when quote is accepted)
			// ACTIVE: driven by the order (completeOrder -> COMPLETED, cancelOrder -> CANCELLED), not by the buyer here
			// COMPLETED → CLOSED (buyer marks as done/paid)
			// OPEN → CANCELLED (buyer cancels before accepting quote)

			if (currentStatus === status) {
				throw new BadRequestException(`Service request is already ${status}.`);
			}

			// Prevent invalid transitions
			if (currentStatus === ServiceRequestStatus.CLOSED) {
				throw new BadRequestException('Cannot change status of a CLOSED service request. Contact admin to reopen.');
			}

			if (currentStatus === ServiceRequestStatus.CANCELLED) {
				throw new BadRequestException('Cannot change status of a CANCELLED service request.');
			}

			// Only allow specific transitions
			const allowedTransitions: Record<ServiceRequestStatus, ServiceRequestStatus[]> = {
				[ServiceRequestStatus.DRAFT]: [ServiceRequestStatus.OPEN, ServiceRequestStatus.CANCELLED],
				[ServiceRequestStatus.OPEN]: [ServiceRequestStatus.CANCELLED],
				[ServiceRequestStatus.ACTIVE]: [], // an ACTIVE job has an order: finish or cancel it on the order (completeOrder / cancelOrder)
				[ServiceRequestStatus.COMPLETED]: [ServiceRequestStatus.CLOSED],
				[ServiceRequestStatus.CLOSED]: [], // No transitions allowed for buyer
				[ServiceRequestStatus.CANCELLED]: [], // No transitions allowed
			};

			const allowed = allowedTransitions[currentStatus] || [];
			if (!allowed.includes(status)) {
				throw new BadRequestException(
					`Invalid status transition from ${currentStatus} to ${status}. Allowed transitions: ${allowed.join(', ')}`,
				);
			}
		}

		// ADMIN can update any service request and reopen CLOSED → OPEN
		if (userRole === 'ADMIN') {
			// Admin can make any transition, including reopening CLOSED requests
			// No validation needed for admin
		}

		const result = await this.serviceRequestModel
			.findByIdAndUpdate(
				requestIdObj,
				{ reqStatus: status },
				{
					new: true,
				},
			)
			.exec();

		if (!result) {
			throw new InternalServerErrorException(Message.UPDATE_FAILED);
		}
		if (status === ServiceRequestStatus.CANCELLED) await this.closePendingQuotes(result, userId);

		return result;
	}

	/** One buyer cannot have two OPEN requests with the same title. Other buyers' titles do not matter. */
	private async assertNoOpenTitle(buyerOrgId: any, title: string, exceptId?: any): Promise<void> {
		const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const same = await this.serviceRequestModel.exists({
			reqBuyerOrgId: buyerOrgId,
			reqStatus: ServiceRequestStatus.OPEN,
			reqTitle: { $regex: new RegExp(`^${escaped}$`, 'i') },
			...(exceptId && { _id: { $ne: exceptId } }),
		});
		if (same) throw new BadRequestException(`You already have an open request with the title "${title}". Choose a different title.`);
	}

	/** Nobody can accept a quote on a cancelled request, so its pending quotes are rejected and the providers told. */
	private async closePendingQuotes(job: any, buyerId: any): Promise<void> {
		const pending: any[] = await this.quoteModel.find({ quoteServiceReqId: job._id, quoteStatus: 'PENDING' }).lean().exec();
		if (!pending.length) return;
		await this.quoteModel.updateMany({ _id: { $in: pending.map((q) => q._id) }, quoteStatus: 'PENDING' }, { quoteStatus: 'REJECTED' });
		for (const quote of pending) {
			await this.notificationService.notify({
				type: NotificationType.QUOTE_REJECTED,
				message: `The request "${job.reqTitle}" was cancelled by the buyer.`,
				messageKey: 'REQUEST_CANCELLED',
				messageArg: job.reqTitle,
				relatedQuoteId: quote._id,
				senderUserId: buyerId,
				receiverUserId: quote.quoteCreatedByUserId,
				isDemo: job.isDemo,
			});
		}
	}

	/** Admin closes a request. */
	public async closeServiceRequestForAdmin(requestId: string, adminId: ObjectId): Promise<ServiceRequest> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);
		return await this.updateServiceRequestStatus(requestIdObj, ServiceRequestStatus.CLOSED, adminId, 'ADMIN');
	}
}
