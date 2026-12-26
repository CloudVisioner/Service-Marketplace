import { Schema } from 'mongoose';

/** A message sent from the public "Contact us" form. Admins read them in the admin portal. */
const SupportRequestSchema = new Schema(
	{
		name: { type: String, required: true, trim: true, maxlength: 100 },
		email: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
		topic: { type: String, required: true, trim: true, maxlength: 60 },
		message: { type: String, required: true, trim: true, maxlength: 2000 },
		status: { type: String, enum: ['NEW', 'DONE'], default: 'NEW', required: true },
	},
	{ timestamps: true, collection: 'supportRequests' },
);

SupportRequestSchema.index({ createdAt: -1 });
SupportRequestSchema.index({ status: 1 });

export default SupportRequestSchema;
