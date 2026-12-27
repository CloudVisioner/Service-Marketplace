import { Schema } from 'mongoose';
import { sandboxPlugin } from '../demo/sandbox.plugin';

/**
 * One row per AI call. Never stores the buyer's text or the model's answer: only who, when, how long, how it ended.
 * For an admin page later.
 */
const AiCallLogSchema = new Schema(
	{
		userId: { type: Schema.Types.ObjectId, required: true, ref: 'User', index: true },
		kind: { type: String, enum: ['extract', 'match'], required: true },
		provider: { type: String },
		model: { type: String },
		status: { type: String, enum: ['success', 'error', 'rate_limited', 'invalid_input'], required: true },
		errorCode: { type: String },
		durationMs: { type: Number },
		promptTokens: { type: Number },
		outputTokens: { type: Number },
		totalTokens: { type: Number },
	},
	{ timestamps: true, collection: 'aiCallLogs' },
);

AiCallLogSchema.plugin(sandboxPlugin);

export default AiCallLogSchema;
