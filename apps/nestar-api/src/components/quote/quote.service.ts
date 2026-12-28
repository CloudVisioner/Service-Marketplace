/** Quotes from the provider side: send, edit and withdraw. */
import { isOrgBlocked } from '../../libs/account-status';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, ObjectId } from 'mongoose';
import { Quote } from '../../libs/dto/quote/quote';
import { QuoteInput } from '../../libs/dto/quote/quote.input';
import { QuoteStatus } from '../../libs/enums/quote.enum';
import { ServiceRequestStatus } from '../../libs/enums/service-request.enum';
import { Message } from '../../libs/enums/common.enum';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { NotificationService } from '../notification/notification.service';
import { NotificationType } from '../../libs/enums/notification.enum';
import { isQuoteExpired, QUOTE_EXPIRED_MESSAGE } from '../../libs/quote-expiry';
import { loadViewer, Viewer } from '../service-request/service-request-access';
import { assertValidQuoteExpiry } from './valid-until';

@Injectable()
export class QuoteService {
	constructor(
		@InjectModel('Quote') private quoteModel: Model<Quote>,
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<any>,
		@InjectModel('Organization') private organizationModel: Model<any>,
		@InjectModel('User') private userModel: Model<any>,
		private notificationService: NotificationService,
	) {}

	/**
	 * A provider sends a quote for an OPEN request, one live quote per company per request.
	 * The buyer is notified.
	 */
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

	/** Finds a quote that belongs to the provider's organization. Anything else answers "not found". */
	private async findOwnQuote(viewer: Viewer, quoteId: any): Promise<any> {
		if (viewer.kind !== 'PROVIDER' || !viewer.orgIds.length) throw new NotFoundException(Message.NO_DATA_FOUND);
		const quote = await this.quoteModel.findOne({ _id: quoteId, quoteProviderOrgId: { $in: viewer.orgIds } }).lean().exec();
		if (!quote) throw new NotFoundException(Message.NO_DATA_FOUND);
		return quote;
	}

	/** The provider edits their own quote while it is still PENDING and not expired. */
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

	/** The provider withdraws their own PENDING quote. Messages about it are removed and the buyer is told. */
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
}
