import { Schema } from 'mongoose';
import { sandboxPlugin } from '../demo/sandbox.plugin';

const RatingSchema = new Schema(
	{
		/** Set only on demo records. The demo reset deletes these and nothing else. */
		isDemo: { type: Boolean },

		/** Hidden by an admin: others cannot see or act on it. Nothing is deleted. */
		isHidden: { type: Boolean },
		hiddenAt: { type: Date },
		hiddenBy: { type: Schema.Types.ObjectId, ref: 'User' },

		orgId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'Organization',
		},
		
		userId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'User',
		},

		rating: {
			type: Number,
			required: true,
			min: 1,
			max: 5,
		},

		comment: {
			type: String,
			maxlength: 500,
		},

		/** The completed order this review is about. */
		orderId: {
			type: Schema.Types.ObjectId,
			ref: 'Order',
		},
	},
	{ timestamps: true, collection: 'ratings' },
);

// Unique index: one user can only have one rating per organization
RatingSchema.index({ userId: 1, orgId: 1 }, { unique: true });

RatingSchema.plugin(sandboxPlugin);

export default RatingSchema;
