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

@Injectable()
export class OrderService {
	constructor(
		@InjectModel('Order') private orderModel: Model<Order>,
		@InjectModel('Quote') private quoteModel: Model<any>,
		@InjectModel('ServiceRequest') private serviceRequestModel: Model<any>,
		@InjectModel('Organization') private organizationModel: Model<any>,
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
		return this.changeStatus(orderId, userId, 'BUYER', OrderStatus.DELIVERED, OrderStatus.COMPLETED, async (order, session) => {
			await this.serviceRequestModel.updateOne(
				{ _id: order.orderServiceReqId, reqStatus: ServiceRequestStatus.ACTIVE },
				{ reqStatus: ServiceRequestStatus.COMPLETED },
				{ session },
			);
		});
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
			viewer.kind === side && viewer.orgId
				? side === 'BUYER'
					? { orderBuyerOrgId: viewer.orgId }
					: { orderProviderOrgId: viewer.orgId }
				: { _id: { $in: [] } };
		const order = await this.orderModel.findOne({ $and: [sideFilter, { _id: orderIdObj }] }).lean().exec();
		if (!order) {
			throw new NotFoundException(Message.NO_DATA_FOUND);
		}

		return await this.connection.transaction(async (session) => {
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
			if (input.search.buyerOrgId) {
				match.orderBuyerOrgId = shapeIntoMongoObjectId(input.search.buyerOrgId);
			}
			if (input.search.providerOrgId) {
				match.orderProviderOrgId = shapeIntoMongoObjectId(input.search.providerOrgId);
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
			if (input.search.createdAtFrom || input.search.createdAtTo) {
				match.createdAt = {};
				if (input.search.createdAtFrom) {
					match.createdAt.$gte = new Date(input.search.createdAtFrom);
				}
				if (input.search.createdAtTo) {
					match.createdAt.$lte = new Date(input.search.createdAtTo);
				}
			}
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
									as: 'buyerOrg',
								},
							},
							{
								$unwind: { path: '$buyerOrg', preserveNullAndEmptyArrays: true },
							},
							{
								$lookup: {
									from: 'organizations',
									localField: 'orderProviderOrgId',
									foreignField: '_id',
									as: 'providerOrg',
								},
							},
							{
								$unwind: { path: '$providerOrg', preserveNullAndEmptyArrays: true },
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
	 * Admin: Get order by ID
	 */
	public async getOrderByIdForAdmin(orderId: string): Promise<Order> {
		const orderIdObj = shapeIntoMongoObjectId(orderId);
		const order = await this.orderModel.findById(orderIdObj).exec();

		if (!order) {
			throw new BadRequestException('Order not found.');
		}

		return order;
	}

	/**
	 * Admin: Change order status
	 */
	public async changeOrderStatusForAdmin(orderId: string, orderStatus: OrderStatus, adminNotes: string | undefined, adminId: ObjectId): Promise<Order> {
		const orderIdObj = shapeIntoMongoObjectId(orderId);
		const order = await this.orderModel.findById(orderIdObj).exec();

		if (!order) {
			throw new BadRequestException('Order not found.');
		}

		const updateData: any = {
			orderStatus,
		};

		if (adminNotes) {
			updateData.adminNotes = adminNotes;
		}

		const result = await this.orderModel.findByIdAndUpdate(
			orderIdObj,
			updateData,
			{ new: true },
		).exec();

		if (!result) {
			throw new InternalServerErrorException(Message.UPDATE_FAILED);
		}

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
