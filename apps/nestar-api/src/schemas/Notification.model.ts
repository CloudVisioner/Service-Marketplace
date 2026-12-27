import { Schema } from 'mongoose';
import { NotificationType } from '../libs/enums/notification.enum';
import { sandboxPlugin } from '../demo/sandbox.plugin';

const NotificationSchema = new Schema(
	{
		/** Set only on demo records. The demo reset deletes these and nothing else. */
		isDemo: { type: Boolean },

		type: {
			type: String,
			enum: NotificationType,
			required: true,
		},

		message: {
			type: String,
			required: true,
		},

		/** Which sentence this is and its value, so the screen can write it in the reader's language. */
		messageKey: { type: String },
		messageArg: { type: String },

		read: {
			type: Boolean,
			default: false,
		},

		relatedQuoteId: {
			type: Schema.Types.ObjectId,
			ref: 'Quote',
		},

		senderUserId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'User',
		},

		receiverUserId: {
			type: Schema.Types.ObjectId,
			required: true,
			ref: 'User',
		},
	},
	{ timestamps: true, collection: 'notifications' },
);

NotificationSchema.plugin(sandboxPlugin);

export default NotificationSchema;
