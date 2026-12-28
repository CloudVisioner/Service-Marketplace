/** The buyer's answer to a quote: accept (creates the order) or reject. */
import { MSG_COMPANY_UNAVAILABLE, isOrgBlocked } from '../../libs/account-status';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, ObjectId } from 'mongoose';
import { Quote } from '../../libs/dto/quote/quote';
import { QuoteStatus } from '../../libs/enums/quote.enum';
import { ServiceRequestStatus } from '../../libs/enums/service-request.enum';
import { OrderStatus } from '../../libs/enums/order.enum';
import { Message } from '../../libs/enums/common.enum';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { NotificationService } from '../notification/notification.service';
import { NotificationType } from '../../libs/enums/notification.enum';
import { Order } from '../../libs/dto/order/order';
import { AcceptQuoteResponse } from '../../libs/dto/quote/accept-quote-response';
import { isQuoteExpired, QUOTE_EXPIRED_MESSAGE, expiredQuoteNotices } from '../../libs/quote-expiry';
import { loadViewer, Viewer } from '../service-request/service-request-access';

@Injectable()
export class QuoteDecisionService {
	constructor(
		@InjectModel('Quote') private quoteModel: Model<Quote>,
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<any>,
		@InjectModel('User') private userModel: Model<any>,
		@InjectModel('Order') private orderModel: Model<Order>,
		@InjectConnection() private connection: Connection,
		private notificationService: NotificationService,
	) {}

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

	/** Tells both sides that a quote ran out of time. */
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

	/** The buyer turns down a PENDING quote; the provider is told. */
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
}
