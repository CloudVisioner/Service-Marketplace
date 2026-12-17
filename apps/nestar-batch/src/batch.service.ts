import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { expiredPendingQuotesFilter } from '../../nestar-api/src/libs/quote-expiry';

@Injectable()
export class BatchService {
	private readonly logger = new Logger('BatchService');

	constructor(@InjectModel('Quote') private readonly quoteModel: Model<any>) {}

	/**
	 * Marks expired quotes as EXPIRED. Only PENDING quotes are touched, so ACCEPTED, REJECTED and CANCELLED quotes
	 * never change. Safe to run twice: the second run finds nothing left to change.
	 * (The API also refuses to accept an expired quote even if this job has not run yet.)
	 */
	public async expireQuotes(now: Date = new Date()): Promise<number> {
		const result = await this.quoteModel.updateMany(expiredPendingQuotesFilter(now), { $set: { quoteStatus: 'EXPIRED' } });
		this.logger.log(`Expired quotes marked: ${result.modifiedCount}`);
		return result.modifiedCount;
	}
}
