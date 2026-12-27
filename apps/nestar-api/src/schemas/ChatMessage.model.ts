import { Schema } from 'mongoose';
import { sandboxPlugin } from '../demo/sandbox.plugin';

export const CHAT_MAX_LENGTH = 1000;

/** One line of a private chat. The chat belongs to a quote (an order is made from a quote and shares its chat). */
const ChatMessageSchema = new Schema(
	{
		/** Set only on demo records. The demo reset deletes these and nothing else. */
		isDemo: { type: Boolean },
		quoteId: { type: Schema.Types.ObjectId, required: true, ref: 'Quote' },
		senderUserId: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
		receiverUserId: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
		text: { type: String, required: true, maxlength: CHAT_MAX_LENGTH },
		read: { type: Boolean, default: false },
	},
	{ timestamps: true, collection: 'chatMessages' },
);

ChatMessageSchema.index({ quoteId: 1, createdAt: 1 });
ChatMessageSchema.index({ receiverUserId: 1, read: 1 });
ChatMessageSchema.index({ senderUserId: 1 });

ChatMessageSchema.plugin(sandboxPlugin);

export default ChatMessageSchema;
