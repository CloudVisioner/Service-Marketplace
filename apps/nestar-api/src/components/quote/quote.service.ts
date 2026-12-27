import { MSG_COMPANY_UNAVAILABLE, isOrgBlocked } from '../../libs/account-status';
import { containsText } from '../../libs/search';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, ObjectId } from 'mongoose';
import { Quote } from '../../libs/dto/quote/quote';
import { QuoteInput } from '../../libs/dto/quote/quote.input';
import { QuoteStatus } from '../../libs/enums/quote.enum';
import { ServiceRequestStatus } from '../../libs/enums/service-request.enum';
import { OrderStatus } from '../../libs/enums/order.enum';
import { Message } from '../../libs/enums/common.enum';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { NotificationService } from '../notification/notification.service';
import { NotificationType } from '../../libs/enums/notification.enum';
import { Order } from '../../libs/dto/order/order';
import { AcceptQuoteResponse } from '../../libs/dto/quote/accept-quote-response';
import { UserRole } from '../../libs/enums/user.enum';
import { isQuoteExpired, QUOTE_EXPIRED_MESSAGE, expiredQuoteNotices } from '../../libs/quote-expiry';
import { jobVisibilityFilter, loadViewer, quoteVisibilityFilter, Viewer } from '../service-request/service-request-access';
import { assertValidQuoteExpiry } from './valid-until';
import { createdRange } from '../../libs/created-range';

@Injectable()
export class QuoteService {
	constructor(
		@InjectModel('Quote') private quoteModel: Model<Quote>,
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<any>,
		@InjectModel('Organization') private organizationModel: Model<any>,
		@InjectModel('User') private userModel: Model<any>,
		@InjectModel('Order') private orderModel: Model<Order>,
		@InjectConnection() private connection: Connection,
		private notificationService: NotificationService,
	) {}

	public async createQuote(orgId: ObjectId, userId: ObjectId, input: QuoteInput): Promise<Quote> {
		try {
			// Rule: Only PROVIDER users can create quotes
			const user = await this.userModel.findById(userId).exec();
			if (!user) {
				throw new BadRequestException('User not found.');
			}

			if (user.userRole !== 'PROVIDER') {
				throw new BadRequestException('Only PROVIDER users can create quotes.');
			}

			// Verify organization exists and user owns it
			const org = await this.organizationModel
				.findOne({
					_id: orgId,
					orgOwnerUserId: userId,
				})
				.exec();

			if (!org) {
				throw new BadRequestException('Organization not found or you are not the owner.');
			}

			// Rule: Must own SERVICE_PROVIDER org
			if (org.orgType !== 'SERVICE_PROVIDER') {
				throw new BadRequestException('Only SERVICE_PROVIDER organizations can send quotes.');
			}

			// Verify service request exists
			const serviceRequest = await this.serviceRequestModel
				.findById(input.quoteServiceReqId)
				.exec();

			if (
				!serviceRequest ||
				!!serviceRequest.isDemo !== !!user.isDemo ||
				serviceRequest.isHidden ||
				(await isOrgBlocked(this.quoteModel.db, serviceRequest.reqBuyerOrgId))
			) {
				throw new BadRequestException('Service request not found.');
			}

			// Verify service request is open for quotes
			if (serviceRequest.reqStatus !== ServiceRequestStatus.OPEN) {
				throw new BadRequestException(`Service request is not open for quotes. Current status: ${serviceRequest.reqStatus}. Only OPEN service requests can receive quotes.`);
			}

			assertValidQuoteExpiry(input.quoteValidUntil, serviceRequest.reqDeadline);

			// Check if quote already exists from this organization
			const existingQuote = await this.quoteModel
				.findOne({
					quoteServiceReqId: input.quoteServiceReqId,
					quoteProviderOrgId: orgId,
					quoteStatus: { $in: [QuoteStatus.PENDING, QuoteStatus.ACCEPTED] },
				})
				.exec();

			if (existingQuote) {
				throw new BadRequestException('You have already submitted a quote for this request');
			}

			const quoteData = {
				...input,
				quoteProviderOrgId: orgId,
				quoteCreatedByUserId: userId,
				quoteStatus: QuoteStatus.PENDING,
				quoteTotalLikes: 0,
				...(user.isDemo && { isDemo: true }),
			};

			const result = await this.quoteModel.create(quoteData);

			// Update service request quote count
			await this.serviceRequestModel.findByIdAndUpdate(input.quoteServiceReqId, {
				$inc: { reqTotalQuotes: 1 },
			});

			// Denormalized counter on user (provider) — kept in sync for admin/raw DB views
			await this.userModel.findByIdAndUpdate(userId, { $inc: { userTotalQuotes: 1 } }).exec();

			// Create notification for buyer - QUOTE_SENT
			await this.notificationService.createNotification({
				type: NotificationType.QUOTE_SENT,
				message: `A new quote has been submitted for your service request: ${serviceRequest.reqTitle}`,
				messageKey: 'QUOTE_RECEIVED',
				messageArg: serviceRequest.reqTitle,
				relatedQuoteId: result._id,
				senderUserId: userId,
				receiverUserId: serviceRequest.reqCreatedByUserId,
				isDemo: serviceRequest.isDemo,
			});

			return result;
		} catch (err) {
			console.log('Error, QuoteService.createQuote:', err.message);
			if (err instanceof BadRequestException) throw err;
			throw new BadRequestException(Message.CREATE_FAILED);
		}
	}

	/**
	 * Buyer accepts a quote. In ONE transaction: the job goes OPEN -> ACTIVE, the quote becomes ACCEPTED, the other
	 * PENDING quotes become REJECTED and the order is created. Each step claims its record with a filter on the old
	 * status, so accepting twice, or two quotes at the same time, creates only one order (the second one fails).
	 * A quote on a job that is not in the buyer's organization answers "not found".
	 */
	public async acceptQuote(quoteId: ObjectId, buyerId: ObjectId): Promise<AcceptQuoteResponse> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);
		const viewer = await loadViewer(this.userModel, buyerId);
		const quote = await this.findQuoteOnBuyerJob(viewer, quoteIdObj);
		const buyerOrgId = quote.jobBuyerOrgId;
		if (quote.isHidden) throw new NotFoundException(Message.NO_DATA_FOUND);
		if (await isOrgBlocked(this.quoteModel.db, quote.quoteProviderOrgId)) throw new BadRequestException(MSG_COMPANY_UNAVAILABLE);

		let result: any;
		// The quotes that lose when this one is accepted (read first, to tell their providers afterwards).
		const losers: any[] = await this.quoteModel
			.find({ quoteServiceReqId: quote.quoteServiceReqId, _id: { $ne: quoteIdObj }, quoteStatus: QuoteStatus.PENDING })
			.lean()
			.exec();
		try {
		result = await this.connection.transaction(async (session) => {
			// 1. claim the job (only an OPEN job can accept a quote)
			const job = await this.serviceRequestModel
				.findOneAndUpdate(
					{ _id: quote.quoteServiceReqId, reqBuyerOrgId: buyerOrgId, reqStatus: ServiceRequestStatus.OPEN },
					{ reqStatus: ServiceRequestStatus.ACTIVE },
					{ new: true, session },
				)
				.exec();
			if (!job) {
				const now: any = await this.serviceRequestModel.findById(quote.quoteServiceReqId).select('reqStatus').session(session).lean().exec();
				throw new BadRequestException(
					`Cannot accept quote. Service request is ${now?.reqStatus}. Only OPEN service requests can accept quotes.`,
				);
			}

			// 2. claim the quote (only a PENDING quote can be accepted)
			const acceptedQuote = await this.quoteModel
				.findOneAndUpdate(
					{ _id: quoteIdObj, quoteStatus: QuoteStatus.PENDING },
					{ quoteStatus: QuoteStatus.ACCEPTED },
					{ new: true, session },
				)
				.exec();
			if (!acceptedQuote) {
				const now: any = await this.quoteModel.findById(quoteIdObj).select('quoteStatus').session(session).lean().exec();
				if (now?.quoteStatus === QuoteStatus.EXPIRED) throw new BadRequestException(QUOTE_EXPIRED_MESSAGE);
				throw new BadRequestException('Quote is not in pending status');
			}

			// The server decides, not the batch app: a quote past its date cannot be accepted, even if the hourly
			// job has not marked it EXPIRED yet. Throwing here rolls the whole transaction back (job stays OPEN).
			if (isQuoteExpired(acceptedQuote)) {
				throw new BadRequestException(QUOTE_EXPIRED_MESSAGE);
			}

			// 3. reject the other pending quotes of this job
			await this.quoteModel.updateMany(
				{ quoteServiceReqId: quote.quoteServiceReqId, _id: { $ne: quoteIdObj }, quoteStatus: QuoteStatus.PENDING },
				{ quoteStatus: QuoteStatus.REJECTED },
				{ session },
			);

			// 4. create the order (a unique index on orderQuoteId allows only one order per quote)
			const [newOrder] = await this.orderModel.create(
				[
					{
						orderBuyerOrgId: buyerOrgId,
						orderProviderOrgId: quote.quoteProviderOrgId,
						orderServiceReqId: quote.quoteServiceReqId,
						orderQuoteId: quoteIdObj,
						orderCreatedByUserId: buyerId,
						orderStatus: OrderStatus.NEW,
						orderAmount: quote.quoteAmount,
						...(job.isDemo && { isDemo: true }),
					},
				],
				{ session },
			);

			return { quote: acceptedQuote, serviceRequest: job, order: newOrder };
		});
		} catch (err) {
			// Tidy up: mark the expired quote EXPIRED now (only if it is still PENDING).
			if (err instanceof BadRequestException && err.message === QUOTE_EXPIRED_MESSAGE) {
				const marked = await this.quoteModel.updateOne({ _id: quoteIdObj, quoteStatus: QuoteStatus.PENDING }, { quoteStatus: QuoteStatus.EXPIRED });
				if (marked.modifiedCount) await this.tellQuoteExpired(quote);
			}
			throw err;
		}

		// Notification after the transaction (a failed notification must not undo the order)
		try {
			await this.notificationService.createNotification({
				type: NotificationType.QUOTE_ACCEPTED,
				message: `Your quote was accepted! Order #${result.order._id.toString().slice(-6)}`,
				messageKey: 'QUOTE_ACCEPTED',
				messageArg: result.order._id.toString().slice(-6),
				relatedQuoteId: quoteIdObj,
				senderUserId: buyerId,
				receiverUserId: quote.quoteCreatedByUserId,
				isDemo: result.serviceRequest.isDemo,
			});
		} catch (err) {
			console.log('Notification failed, QuoteService.acceptQuote:', err.message);
		}

		for (const lost of losers) {
			await this.notificationService.notify({
				type: NotificationType.QUOTE_REJECTED,
				message: `The buyer chose another quote for "${result.serviceRequest.reqTitle}".`,
				messageKey: 'QUOTE_OTHER_CHOSEN',
				messageArg: result.serviceRequest.reqTitle,
				relatedQuoteId: lost._id,
				senderUserId: buyerId,
				receiverUserId: lost.quoteCreatedByUserId,
				isDemo: result.serviceRequest.isDemo,
			});
		}

		return result as any;
	}

	private async tellQuoteExpired(quote: any): Promise<void> {
		const db = this.quoteModel.db;
		const job: any = await db.collection('serviceRequests').findOne({ _id: quote.quoteServiceReqId });
		if (!job) return;
		const org: any = await db.collection('organizations').findOne({ _id: quote.quoteProviderOrgId });
		for (const notice of expiredQuoteNotices(quote, job, org?.organizationName || 'a provider')) {
			await this.notificationService.notify(notice as any);
		}
	}

	/** Finds a quote whose job belongs to the buyer's organization. Anything else answers "not found". */
	private async findQuoteOnBuyerJob(viewer: Viewer, quoteId: any): Promise<any> {
		if (viewer.kind !== 'BUYER' || !viewer.orgIds.length) throw new NotFoundException(Message.NO_DATA_FOUND);
		const quote = await this.quoteModel.findById(quoteId).lean().exec();
		if (!quote) throw new NotFoundException(Message.NO_DATA_FOUND);
		const job = await this.serviceRequestModel
			.findOne({ _id: quote.quoteServiceReqId, reqBuyerOrgId: { $in: viewer.orgIds } })
			.select('reqBuyerOrgId')
			.lean()
			.exec();
		if (!job) throw new NotFoundException(Message.NO_DATA_FOUND);
		return { ...quote, jobBuyerOrgId: (job as any).reqBuyerOrgId };
	}

	/** Finds a quote that belongs to the provider's organization. Anything else answers "not found". */
	private async findOwnQuote(viewer: Viewer, quoteId: any): Promise<any> {
		if (viewer.kind !== 'PROVIDER' || !viewer.orgIds.length) throw new NotFoundException(Message.NO_DATA_FOUND);
		const quote = await this.quoteModel.findOne({ _id: quoteId, quoteProviderOrgId: { $in: viewer.orgIds } }).lean().exec();
		if (!quote) throw new NotFoundException(Message.NO_DATA_FOUND);
		return quote;
	}

	public async rejectQuote(quoteId: ObjectId, buyerId: ObjectId): Promise<Quote> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);
		const viewer = await loadViewer(this.userModel, buyerId);
		const quote = await this.findQuoteOnBuyerJob(viewer, quoteIdObj);

		// Block rejecting ACCEPTED quotes - use cancelOrder() API instead
		if (quote.quoteStatus === QuoteStatus.ACCEPTED) {
			throw new BadRequestException(
				'Cannot reject an accepted quote. This quote has already been accepted and an order has been created. Use the cancelOrder API if you need to cancel the order.',
			);
		}

		// Only PENDING quotes can be rejected. The filter on the old status makes it safe against double clicks.
		const result = await this.quoteModel
			.findOneAndUpdate({ _id: quoteIdObj, quoteStatus: QuoteStatus.PENDING }, { quoteStatus: QuoteStatus.REJECTED }, { new: true })
			.exec();
		if (!result) {
			throw new BadRequestException(
				`Cannot reject quote. Quote status is ${quote.quoteStatus}. Only PENDING quotes can be rejected.`,
			);
		}

		const job: any = await this.serviceRequestModel.findById(result.quoteServiceReqId).select('reqTitle isDemo').lean().exec();
		await this.notificationService.notify({
			type: NotificationType.QUOTE_REJECTED,
			message: `Your quote for "${job?.reqTitle}" was not accepted.`,
			messageKey: 'QUOTE_NOT_ACCEPTED',
			messageArg: job?.reqTitle,
			relatedQuoteId: quoteIdObj as any,
			senderUserId: buyerId,
			receiverUserId: (result as any).quoteCreatedByUserId,
			isDemo: job?.isDemo,
		});

		return result;
	}

	public async getQuotesByRequest(requestId: ObjectId, userId?: ObjectId | null): Promise<Quote[]> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);

		// Same access rule as the job itself (see service-request-access.ts). A job the user may not see
		// answers "not found". On a visible job a provider sees only their own quotes.
		const viewer = await loadViewer(this.userModel, userId);
		const visibility = await jobVisibilityFilter(viewer, this.quoteModel as any);
		const visibleJob = await this.serviceRequestModel.findOne({ $and: [visibility, { _id: requestIdObj }] }).select('_id').lean().exec();
		if (!visibleJob) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}

		const result = await this.quoteModel
			.aggregate([
				{ $match: { quoteServiceReqId: requestIdObj, ...quoteVisibilityFilter(viewer) } },
				{
					$lookup: {
						from: 'organizations',
						localField: 'quoteProviderOrgId',
						foreignField: '_id',
						as: 'quoteProviderOrgData',
					},
				},
				{
					$unwind: { path: '$quoteProviderOrgData', preserveNullAndEmptyArrays: true },
				},
				{
					$lookup: {
						from: 'users',
						localField: 'quoteCreatedByUserId',
						foreignField: '_id',
						as: 'quoteCreatedByUserData',
					},
				},
				{
					$unwind: { path: '$quoteCreatedByUserData', preserveNullAndEmptyArrays: true },
				},
				{ $sort: { createdAt: -1 } },
			])
			.exec();

		return result;
	}

	public async getQuotesByOrganization(orgId: ObjectId, userId: ObjectId, userRole: string): Promise<Quote[]> {
		const orgIdObj = shapeIntoMongoObjectId(orgId);
		const userIdObj = shapeIntoMongoObjectId(userId);

		// Verify organization exists
		const org = await this.organizationModel.findById(orgIdObj).exec();
		if (!org) {
			throw new BadRequestException('Organization not found.');
		}

		// Check access: Admin can see all, Owner can see their own org's quotes
		const orgOwnerId = shapeIntoMongoObjectId(org.orgOwnerUserId);
		const isAdmin = userRole === UserRole.ADMIN;
		const isOwner = orgOwnerId.equals(userIdObj);

		if (!isAdmin && !isOwner) {
			throw new BadRequestException('You can only view quotes for organizations you own. Access denied.');
		}

		const result = await this.quoteModel
			.aggregate([
				{ $match: { quoteProviderOrgId: orgIdObj } },
				{
					$lookup: {
						from: 'serviceRequests',
						localField: 'quoteServiceReqId',
						foreignField: '_id',
						as: 'quoteServiceReqData',
					},
				},
				{
					$unwind: { path: '$quoteServiceReqData', preserveNullAndEmptyArrays: true },
				},
				{ $sort: { createdAt: -1 } },
			])
			.exec();

		return result;
	}

	public async updateQuote(quoteId: ObjectId, userId: ObjectId, input: any): Promise<Quote> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);

		// Only a provider of the quote's own organization. Another provider's quote answers "not found".
		const viewer = await loadViewer(this.userModel, userId);
		const quote = await this.findOwnQuote(viewer, quoteIdObj);

		// Only allow updating PENDING quotes that have not expired
		if (quote.quoteStatus === QuoteStatus.EXPIRED || (quote.quoteStatus === QuoteStatus.PENDING && isQuoteExpired(quote))) {
			throw new BadRequestException(QUOTE_EXPIRED_MESSAGE);
		}
		if (quote.quoteStatus !== QuoteStatus.PENDING) {
			throw new BadRequestException(`Cannot update quote. Quote status is ${quote.quoteStatus}. Only PENDING quotes can be updated.`);
		}
		if (input.quoteValidUntil !== undefined) {
			const job = await this.serviceRequestModel.findById(quote.quoteServiceReqId).select('reqDeadline').exec();
			assertValidQuoteExpiry(input.quoteValidUntil, job?.reqDeadline);
		}

		// Build update object with only provided fields
		const updateData: any = {};
		if (input.quoteMessage !== undefined) {
			updateData.quoteMessage = input.quoteMessage;
		}
		if (input.quoteAmount !== undefined) {
			updateData.quoteAmount = input.quoteAmount;
		}
		if (input.quoteValidUntil !== undefined) {
			updateData.quoteValidUntil = input.quoteValidUntil;
		}

		// Check if there's anything to update
		if (Object.keys(updateData).length === 0) {
			throw new BadRequestException('No fields provided to update.');
		}

		// The filter on PENDING stops an edit that arrives at the same time as an accept.
		const result = await this.quoteModel
			.findOneAndUpdate({ _id: quoteIdObj, quoteStatus: QuoteStatus.PENDING }, updateData, { new: true })
			.exec();

		if (!result) {
			throw new BadRequestException('Cannot update quote. Only PENDING quotes can be updated.');
		}

		return result;
	}

	public async deleteQuote(quoteId: ObjectId, userId: ObjectId): Promise<Quote> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);

		// Only a provider of the quote's own organization. Another provider's quote answers "not found".
		const viewer = await loadViewer(this.userModel, userId);
		const quote = await this.findOwnQuote(viewer, quoteIdObj);

		// Only allow deleting PENDING quotes
		if (quote.quoteStatus !== QuoteStatus.PENDING) {
			throw new BadRequestException(`Cannot delete quote. Quote status is ${quote.quoteStatus}. Only PENDING quotes can be deleted.`);
		}

		// Delete the quote
		const result = await this.quoteModel.findOneAndDelete({ _id: quoteIdObj, quoteStatus: QuoteStatus.PENDING }).exec();

		if (!result) {
			throw new BadRequestException('Cannot delete quote. Only PENDING quotes can be deleted.');
		}

		// Update service request quote count
		const job: any = await this.serviceRequestModel
			.findByIdAndUpdate(quote.quoteServiceReqId, { $inc: { reqTotalQuotes: -1 } })
			.lean()
			.exec();
		// Messages that point at the deleted quote would open nothing: remove them, and tell the buyer.
		await this.notificationService.removeForQuote(quoteIdObj);
		await this.quoteModel.db.collection('chatMessages').deleteMany({ quoteId: quoteIdObj });
		if (job) {
			await this.notificationService.notify({
				type: NotificationType.QUOTE_WITHDRAWN,
				message: `A provider withdrew their quote for "${job.reqTitle}".`,
				messageKey: 'QUOTE_WITHDRAWN',
				messageArg: job.reqTitle,
				senderUserId: userId,
				receiverUserId: job.reqCreatedByUserId,
				isDemo: job.isDemo,
			});
		}

		await this.userModel.updateOne(
			{ _id: quote.quoteCreatedByUserId, userTotalQuotes: { $gt: 0 } },
			{ $inc: { userTotalQuotes: -1 } },
		).exec();

		return result;
	}

	public async getProvidersQuote(requestId: ObjectId, buyerId: ObjectId): Promise<Quote[]> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);

		// The job must belong to the buyer's organization. Another buyer's job answers "not found".
		const viewer = await loadViewer(this.userModel, buyerId);
		const visibility = await jobVisibilityFilter(viewer, this.quoteModel as any);
		const serviceRequest = await this.serviceRequestModel.findOne({ $and: [visibility, { _id: requestIdObj }] }).select('_id').lean().exec();
		if (!serviceRequest) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}

		// Get all quotes for this service request with provider and user data
		const result = await this.quoteModel
			.aggregate([
				{ $match: { quoteServiceReqId: requestIdObj, ...quoteVisibilityFilter(viewer) } },
				{
					$lookup: {
						from: 'organizations',
						localField: 'quoteProviderOrgId',
						foreignField: '_id',
						as: 'quoteProviderOrgData',
					},
				},
				{
					$unwind: { path: '$quoteProviderOrgData', preserveNullAndEmptyArrays: true },
				},
				{
					$lookup: {
						from: 'users',
						localField: 'quoteCreatedByUserId',
						foreignField: '_id',
						as: 'quoteCreatedByUserData',
					},
				},
				{
					$unwind: { path: '$quoteCreatedByUserData', preserveNullAndEmptyArrays: true },
				},
				{ $sort: { createdAt: -1 } },
			])
			.exec();

		return result;
	}

	// ============================================================================
	// ADMIN METHODS
	// ============================================================================

	/**
	 * Admin: Get all quotes with pagination and filtering
	 */
	public async getAllQuotesForAdmin(input: any): Promise<any> {
		const match: any = {};

		if (input.search) {
			if (input.search.quoteStatus) {
				match.quoteStatus = input.search.quoteStatus;
			}
			if (input.search.text) {
				// By the provider company's name or the request's title.
				const db = this.quoteModel.db;
				const like = containsText(input.search.text);
				const [orgs, jobs] = await Promise.all([
					db.collection('organizations').find({ organizationName: like }, { projection: { _id: 1 } }).toArray(),
					db.collection('serviceRequests').find({ reqTitle: like }, { projection: { _id: 1 } }).toArray(),
				]);
				match.$or = [{ quoteProviderOrgId: { $in: orgs.map((o) => o._id) } }, { quoteServiceReqId: { $in: jobs.map((j) => j._id) } }];
			}
			if (input.search.amountMin || input.search.amountMax) {
				match.quoteAmount = {};
				if (input.search.amountMin) {
					match.quoteAmount.$gte = input.search.amountMin;
				}
				if (input.search.amountMax) {
					match.quoteAmount.$lte = input.search.amountMax;
				}
			}
			const createdAt = createdRange(input.search);
			if (createdAt) match.createdAt = createdAt;
		}

		const result = await this.quoteModel
			.aggregate([
				{ $match: match },
				{ $sort: { createdAt: -1 } },
				{
					$facet: {
						list: [
							{ $skip: (input.page - 1) * input.limit },
							{ $limit: input.limit },
							{
								$lookup: {
									from: 'organizations',
									localField: 'quoteProviderOrgId',
									foreignField: '_id',
									as: 'quoteProviderOrgData',
								},
							},
							{
								$unwind: { path: '$quoteProviderOrgData', preserveNullAndEmptyArrays: true },
							},
						],
						metaCounter: [{ $count: 'total' }],
					},
				},
			])
			.exec();

		if (!result.length) {
			return { list: [], metaCounter: [{ total: 0 }] };
		}

		return result[0];
	}

	/**
	 * Admin: Get quote by ID
	 */
	public async getQuoteByIdForAdmin(quoteId: string): Promise<Quote> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);
		const quote = await this.quoteModel.findById(quoteIdObj).exec();

		if (!quote) {
			throw new BadRequestException('Quote not found.');
		}

		return quote;
	}

}
