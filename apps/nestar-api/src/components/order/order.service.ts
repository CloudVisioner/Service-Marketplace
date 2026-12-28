/** Orders: reading them and moving them through NEW, IN_PROGRESS, DELIVERED, COMPLETED or CANCELLED. */
import { containsText } from '../../libs/search';
import { markUnrated } from '../../libs/rating-access';
import { BadRequestException, Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, ObjectId } from 'mongoose';
import { Order, OrderInquiry, Orders } from '../../libs/dto/order/order';
import { loadViewer } from '../service-request/service-request-access';
import { orderVisibilityFilter } from './order-access';
import { OrderStatus } from '../../libs/enums/order.enum';
import { QuoteStatus } from '../../libs/enums/quote.enum';
import { ServiceRequestStatus } from '../../libs/enums/service-request.enum';
import { Message } from '../../libs/enums/common.enum';
import { shapeIntoMongoObjectId } from '../../libs/config';
import { NotificationService } from '../notification/notification.service';
import { NotificationType } from '../../libs/enums/notification.enum';
import { createdRange } from '../../libs/created-range';

const ADMIN_ORDER_STATUSES = [OrderStatus.NEW, OrderStatus.IN_PROGRESS, OrderStatus.DELIVERED, OrderStatus.COMPLETED, OrderStatus.CANCELLED];

@Injectable()
export class OrderService {
	constructor(
		@InjectModel('Order') private orderModel: Model<Order>,
		@InjectModel('Quote') private quoteModel: Model<any>,
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<any>,
		@InjectModel('User') private userModel: Model<any>,
		@InjectConnection() private connection: Connection,
		private notificationService: NotificationService,
	) {}

	// ============================================================================
	// BUYER / PROVIDER: read and change an order
	//
	// Flow:  NEW -> IN_PROGRESS -> DELIVERED -> COMPLETED      (or NEW -> CANCELLED)
	//   provider: startOrder (NEW -> IN_PROGRESS), deliverOrder (IN_PROGRESS -> DELIVERED)
	//   buyer:    completeOrder (DELIVERED -> COMPLETED), cancelOrder (NEW -> CANCELLED)
	// No skipping, no going back. No payments: payment is arranged outside the app.
	// An order the user may not see answers "not found", the same as an order that does not exist.
	// ============================================================================

	public async getMyOrders(userId: ObjectId, input: OrderInquiry): Promise<Orders> {
		const viewer = await loadViewer(this.userModel, userId);
		const visibility = orderVisibilityFilter(viewer);
		const filter: any = {};
		if (input.status) filter.orderStatus = input.status;

		const page = Math.max(1, input.page || 1);
		const limit = Math.min(Math.max(1, input.limit || 20), 100);

		const result = await this.orderModel
			.aggregate([
				{ $match: { $and: [visibility, filter] } },
				{ $sort: { createdAt: -1 } },
				{
					$facet: {
						list: [{ $skip: (page - 1) * limit }, { $limit: limit }, ...this.detailStages()],
						metaCounter: [{ $count: 'total' }],
					},
				},
			])
			.exec();

		await markUnrated(this.orderModel.db, viewer.userId, result[0]?.list || []);
		return result[0] || { list: [], metaCounter: [{ total: 0 }] };
	}

	public async getOrder(userId: ObjectId, orderId: ObjectId): Promise<Order> {
		const orderIdObj = shapeIntoMongoObjectId(orderId);
		const viewer = await loadViewer(this.userModel, userId);
		const result = await this.orderModel
			.aggregate([{ $match: { $and: [orderVisibilityFilter(viewer), { _id: orderIdObj }] } }, ...this.detailStages()])
			.exec();
		if (!result.length) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}
		await markUnrated(this.orderModel.db, viewer.userId, result);
		return result[0];
	}

	/** Provider: NEW -> IN_PROGRESS */
	public async startOrder(orderId: ObjectId, userId: ObjectId): Promise<Order> {
		return this.changeStatus(orderId, userId, 'PROVIDER', OrderStatus.NEW, OrderStatus.IN_PROGRESS);
	}

	/** Provider: IN_PROGRESS -> DELIVERED */
	public async deliverOrder(orderId: ObjectId, userId: ObjectId): Promise<Order> {
		return this.changeStatus(orderId, userId, 'PROVIDER', OrderStatus.IN_PROGRESS, OrderStatus.DELIVERED);
	}

	/** Buyer: DELIVERED -> COMPLETED. The job becomes COMPLETED too. */
	public async completeOrder(orderId: ObjectId, userId: ObjectId): Promise<Order> {
		const done = await this.changeStatus(orderId, userId, 'BUYER', OrderStatus.DELIVERED, OrderStatus.COMPLETED, async (order, session) => {
			await this.serviceRequestModel.updateOne(
				{ _id: order.orderServiceReqId, reqStatus: ServiceRequestStatus.ACTIVE },
				{ reqStatus: ServiceRequestStatus.COMPLETED },
				{ session },
			);
		});
		await markUnrated(this.orderModel.db, shapeIntoMongoObjectId(userId), [done]); // the page asks for a rating right away
		return done;
	}

	/** Buyer: NEW -> CANCELLED, only before the provider starts. The job stays closed (CANCELLED), it is not reopened. */
	public async cancelOrder(orderId: ObjectId, userId: ObjectId): Promise<Order> {
		return this.changeStatus(orderId, userId, 'BUYER', OrderStatus.NEW, OrderStatus.CANCELLED, async (order, session) => {
			await this.quoteModel.updateOne({ _id: order.orderQuoteId }, { quoteStatus: QuoteStatus.CANCELLED }, { session });
			await this.serviceRequestModel.updateOne(
				{ _id: order.orderServiceReqId },
				{ reqStatus: ServiceRequestStatus.CANCELLED },
				{ session },
			);
		});
	}

	/**
	 * One safe status change. The change is made with a filter on the old status, so two clicks at the same time
	 * cannot both win. Related records are changed in the same transaction.
	 */
	private async changeStatus(
		orderId: ObjectId,
		userId: ObjectId,
		side: 'BUYER' | 'PROVIDER',
		from: OrderStatus,
		to: OrderStatus,
		sideEffects?: (order: any, session: any) => Promise<void>,
	): Promise<Order> {
		const orderIdObj = shapeIntoMongoObjectId(orderId);
		const viewer = await loadViewer(this.userModel, userId);

		// Only the right side may do this step (providers cannot complete, buyers cannot start). Others: "not found".
		const sideFilter =
			viewer.kind === side
				? side === 'BUYER'
					? { orderBuyerOrgId: { $in: viewer.orgIds } }
					: { orderProviderOrgId: { $in: viewer.orgIds } }
				: { _id: { $in: [] } };
		const order = await this.orderModel.findOne({ $and: [sideFilter, { _id: orderIdObj }] }).lean().exec();
		if (!order) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}

		const changed: any = await this.connection.transaction(async (session) => {
			const updated = await this.orderModel
				.findOneAndUpdate({ _id: orderIdObj, orderStatus: from }, { orderStatus: to }, { new: true, session })
				.exec();
			if (!updated) {
				const now: any = await this.orderModel.findById(orderIdObj).select('orderStatus').session(session).lean().exec();
				throw new BadRequestException(
					`This order is ${now?.orderStatus || order.orderStatus}. You can only change it from ${from} to ${to}.`,
				);
			}
			if (sideEffects) await sideEffects(updated, session);
			return updated;
		});
		await this.tellOtherSide(changed, side, userId);
		return changed;
	}

	/** After the transaction: the buyer hears what the provider did, and the other way round. */
	private async tellOtherSide(order: any, side: 'BUYER' | 'PROVIDER', senderUserId: any): Promise<void> {
		const job: any = await this.serviceRequestModel.findById(order.orderServiceReqId).select('reqTitle reqCreatedByUserId').lean().exec();
		const quote: any = await this.quoteModel.findById(order.orderQuoteId).select('quoteCreatedByUserId').lean().exec();
		const receiverUserId = side === 'PROVIDER' ? job?.reqCreatedByUserId : quote?.quoteCreatedByUserId;
		if (!receiverUserId) return;
		const messages: Record<string, [NotificationType, string]> = {
			[OrderStatus.IN_PROGRESS]: [NotificationType.ORDER_STARTED, 'Work started on'],
			[OrderStatus.DELIVERED]: [NotificationType.ORDER_DELIVERED, 'Delivered, please confirm:'],
			[OrderStatus.COMPLETED]: [NotificationType.ORDER_COMPLETED, 'The buyer confirmed as completed:'],
			[OrderStatus.CANCELLED]: [NotificationType.ORDER_CANCELLED, 'The buyer cancelled the order:'],
		};
		const [type, text] = messages[order.orderStatus];
		await this.notificationService.notify({ type, message: `${text} "${job?.reqTitle}"`, messageKey: type, messageArg: job?.reqTitle, senderUserId, receiverUserId, isDemo: order.isDemo });
	}

	/** Adds buyer org, provider org, job and quote data to each order. Only the fields the pages need. */
	private detailStages(): any[] {
		return [
			{ $lookup: { from: 'organizations', localField: 'orderBuyerOrgId', foreignField: '_id', as: 'orderBuyerOrgData' } },
			{ $unwind: { path: '$orderBuyerOrgData', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'organizations', localField: 'orderProviderOrgId', foreignField: '_id', as: 'orderProviderOrgData' } },
			{ $unwind: { path: '$orderProviderOrgData', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'serviceRequests', localField: 'orderServiceReqId', foreignField: '_id', as: 'orderServiceReqData' } },
			{ $unwind: { path: '$orderServiceReqData', preserveNullAndEmptyArrays: true } },
			{ $lookup: { from: 'quotes', localField: 'orderQuoteId', foreignField: '_id', as: 'orderQuoteData' } },
			{ $unwind: { path: '$orderQuoteData', preserveNullAndEmptyArrays: true } },
		];
	}

	// ============================================================================
	// ADMIN METHODS
	// ============================================================================

	/**
	 * Admin: Get all orders with pagination and filtering
	 */
	public async getAllOrdersForAdmin(input: any): Promise<any> {
		const match: any = {};

		if (input.search) {
			if (input.search.orderStatus) {
				match.orderStatus = input.search.orderStatus;
			}
			if (input.search.text) {
				// By a company name, the request's title, or the full order ID.
				const db = this.orderModel.db;
				const text = input.search.text.trim();
				const like = containsText(text);
				const [orgs, jobs] = await Promise.all([
					db.collection('organizations').find({ organizationName: like }, { projection: { _id: 1 } }).toArray(),
					db.collection('serviceRequests').find({ reqTitle: like }, { projection: { _id: 1 } }).toArray(),
				]);
				const orgIds = orgs.map((o) => o._id);
				match.$or = [
					{ orderBuyerOrgId: { $in: orgIds } },
					{ orderProviderOrgId: { $in: orgIds } },
					{ orderServiceReqId: { $in: jobs.map((j) => j._id) } },
					...(/^[a-f0-9]{24}$/i.test(text) ? [{ _id: shapeIntoMongoObjectId(text) }] : []),
				];
			}
			if (input.search.amountMin || input.search.amountMax) {
				match.orderAmount = {};
				if (input.search.amountMin) {
					match.orderAmount.$gte = input.search.amountMin;
				}
				if (input.search.amountMax) {
					match.orderAmount.$lte = input.search.amountMax;
				}
			}
			const createdAt = createdRange(input.search);
			if (createdAt) match.createdAt = createdAt;
		}

		const result = await this.orderModel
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
									localField: 'orderBuyerOrgId',
									foreignField: '_id',
									as: 'orderBuyerOrgData',
								},
							},
							{
								$unwind: { path: '$orderBuyerOrgData', preserveNullAndEmptyArrays: true },
							},
							{
								$lookup: {
									from: 'organizations',
									localField: 'orderProviderOrgId',
									foreignField: '_id',
									as: 'orderProviderOrgData',
								},
							},
							{
								$unwind: { path: '$orderProviderOrgData', preserveNullAndEmptyArrays: true },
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
	 * Admin: Change order status
	 */
	public async changeOrderStatusForAdmin(orderId: string, orderStatus: OrderStatus, adminNotes: string | undefined, adminId: ObjectId): Promise<Order> {
		const orderIdObj = shapeIntoMongoObjectId(orderId);
		if (!ADMIN_ORDER_STATUSES.includes(orderStatus)) throw new BadRequestException('This order status cannot be set.');
		const order: any = await this.orderModel.findById(orderIdObj).lean().exec();
		if (!order) {
			throw new BadRequestException('Order not found.');
		}

		const result: any = await this.connection.transaction(async (session) => {
			// Finished orders are final, as in the buyer and provider flow. The filter also stops two clicks at once.
			const updated = await this.orderModel
				.findOneAndUpdate(
					{ _id: orderIdObj, orderStatus: { $nin: [OrderStatus.COMPLETED, OrderStatus.CANCELLED] } },
					{ orderStatus, ...(adminNotes && { adminNotes }) },
					{ new: true, session },
				)
				.exec();
			if (!updated) throw new BadRequestException('A completed or cancelled order cannot be changed.');

			// The request (and on cancel, the quote) follow the order.
			if (orderStatus === OrderStatus.COMPLETED || orderStatus === OrderStatus.CANCELLED) {
				const reqStatus = orderStatus === OrderStatus.COMPLETED ? ServiceRequestStatus.COMPLETED : ServiceRequestStatus.CANCELLED;
				await this.serviceRequestModel.updateOne({ _id: order.orderServiceReqId }, { reqStatus }, { session });
			}
			if (orderStatus === OrderStatus.CANCELLED) {
				await this.quoteModel.updateOne({ _id: order.orderQuoteId }, { quoteStatus: QuoteStatus.CANCELLED }, { session });
			}
			return updated;
		});

		return result;
	}

	/**
	 * Admin: Add admin notes to order
	 */
	public async addOrderAdminNotesForAdmin(orderId: string, adminNotes: string, adminId: ObjectId): Promise<Order> {
		const orderIdObj = shapeIntoMongoObjectId(orderId);
		const order = await this.orderModel.findById(orderIdObj).exec();

		if (!order) {
			throw new BadRequestException('Order not found.');
		}

		const existingNotes = (order as any).adminNotes || '';
		const newNotes = existingNotes
			? `${existingNotes}\n\n[${new Date().toISOString()}] ${adminNotes}`
			: adminNotes;

		const result = await this.orderModel.findByIdAndUpdate(
			orderIdObj,
			{ adminNotes: newNotes },
			{ new: true },
		).exec();

		if (!result) {
			throw new InternalServerErrorException(Message.UPDATE_FAILED);
		}

		return result;
	}
}
