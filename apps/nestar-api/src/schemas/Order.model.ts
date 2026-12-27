import { Schema } from 'mongoose';
import { OrderStatus } from '../libs/enums/order.enum';
import { sandboxPlugin } from '../demo/sandbox.plugin';

const OrderSchema = new Schema(
	{
		/** Set only on demo records. The demo reset deletes these and nothing else. */
		isDemo: { type: Boolean },

		orderBuyerOrgId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'Organization',
		},

		orderProviderOrgId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'Organization',
		},

		orderServiceReqId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'ServiceRequest',
		},

		orderQuoteId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'Quote',
		},

		orderCreatedByUserId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'User',
		},

		orderStatus: {
			type: String,
			enum: OrderStatus,
			default: OrderStatus.NEW,
			required: true,
		},

		orderAmount: {
			type: Number,
			required: true,
		},

		adminNotes: {
			type: String,
			required: false,
		},
	},
	{ timestamps: true, collection: 'orders' },
);

// One quote can become only one order (backstop against a double accept).
OrderSchema.index({ orderQuoteId: 1 }, { unique: true });
OrderSchema.index({ orderBuyerOrgId: 1, createdAt: -1 });
OrderSchema.index({ orderProviderOrgId: 1, createdAt: -1 });

OrderSchema.plugin(sandboxPlugin);

export default OrderSchema;
