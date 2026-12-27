import { Schema } from 'mongoose';
import { QuoteStatus } from '../libs/enums/quote.enum';
import { sandboxPlugin } from '../demo/sandbox.plugin';

const QuoteSchema = new Schema(
	{
		/** Set only on demo records. The demo reset deletes these and nothing else. */
		isDemo: { type: Boolean },

		/** Hidden by an admin: others cannot see or act on it. Nothing is deleted. */
		isHidden: { type: Boolean },
		hiddenAt: { type: Date },
		hiddenBy: { type: Schema.Types.ObjectId, ref: 'User' },

		quoteProviderOrgId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'Organization',
		},

		quoteServiceReqId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'ServiceRequest',
		},

		quoteCreatedByUserId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'User',
		},

		quoteMessage: {
			type: String,
			required: true,
		},

		quoteStatus: {
			type: String,
			enum: QuoteStatus,
			required: true,
		},

		quoteTotalLikes: {
			type: Number,
			default: 0,
			required: true,
		},

		quoteAmount: {
			type: Number,
			required: true,
		},

		quoteValidUntil: {
			type: Date,
			required: true,
		},

		isFlagged: {
			type: Boolean,
			default: false,
			required: true,
		},

		flaggedAt: {
			type: Date,
			required: false,
		},

		flaggedBy: {
			type: Schema.Types.ObjectId,
			required: false,
			ref: 'User',
		},

		flagReason: {
			type: String,
			required: false,
		},
	},
	{ timestamps: true, collection: 'quotes' },
);

QuoteSchema.plugin(sandboxPlugin);

export default QuoteSchema;
