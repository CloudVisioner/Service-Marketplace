import { Schema } from 'mongoose';
import { ServiceRequestStatus, Urgency } from '../libs/enums/service-request.enum';
import { sandboxPlugin } from '../demo/sandbox.plugin';

const ServiceRequestSchema = new Schema(
	{
		/** Set only on demo records. The demo reset deletes these and nothing else. */
		isDemo: { type: Boolean },

		/** Hidden by an admin: others cannot see or act on it. Nothing is deleted. */
		isHidden: { type: Boolean },
		hiddenAt: { type: Date },
		hiddenBy: { type: Schema.Types.ObjectId, ref: 'User' },

		reqTitle: {
			type: String,
			required: true,
		},

		reqDescription: {
			type: String,
			required: true,
		},

		reqBuyerOrgId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'Organization',
		},

		reqStatus: {
			type: String,
			enum: ServiceRequestStatus,
			default: ServiceRequestStatus.DRAFT,
			required: true,
		},

		reqCategory: {
			type: String,
			required: true,
		},

		reqSubCategory: {
			type: String,
			required: false,
		},

		reqBudgetRange: {
			type: String,
			required: true,
		},

		reqDeadline: {
			type: Date,
			required: true,
		},

		reqUrgency: {
			type: String,
			enum: Urgency,
			default: Urgency.NORMAL,
			required: true,
		},

		reqSkillsNeeded: {
			type: [String],
			default: [],
		},

		reqAttachments: {
			type: [String],
			default: [],
		},

		reqTotalLikes: {
			type: Number,
			default: 0,
		},

		reqTotalViews: {
			type: Number,
			default: 0,
		},

		reqTotalQuotes: {
			type: Number,
			default: 0,
		},

		reqNewQuotesCount: {
			type: Number,
			default: 0,
		},

		reqCreatedByUserId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'User',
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
	{ timestamps: true, collection: 'serviceRequests' },
);

// Index for buyer queries
ServiceRequestSchema.index({ reqCreatedByUserId: 1, reqStatus: 1 });
ServiceRequestSchema.index({ reqBuyerOrgId: 1, reqStatus: 1 });
ServiceRequestSchema.index({ reqCategory: 1, reqStatus: 1 });

ServiceRequestSchema.plugin(sandboxPlugin);

export default ServiceRequestSchema;
