/** Scheduled jobs: expire old quotes, delete finished demo sandboxes, reset the demo data. */
import { Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model } from 'mongoose';
import { resetDemoData, siteUrl } from '../../nestar-api/src/demo/demo-data';
import { isDemoMode } from '../../nestar-api/src/demo/demo-accounts';
import { cleanupSandboxes } from '../../nestar-api/src/demo/sandbox';
import { expiredPendingQuotesFilter, expiredQuoteNotices } from '../../nestar-api/src/libs/quote-expiry';

@Injectable()
export class BatchService {
	private readonly logger = new Logger('BatchService');

	constructor(
		@InjectModel('Quote') private readonly quoteModel: Model<any>,
		@InjectConnection() private readonly connection: Connection,
	) {}

	/** Deletes the data of expired demo sandboxes. Runs even with DEMO_MODE off, so nothing is left behind. */
	public async cleanupSandboxes(now: Date = new Date()): Promise<number> {
		const count = await cleanupSandboxes(this.connection, now);
		if (count) this.logger.log(`Expired demo sandboxes removed: ${count}`);
		return count;
	}

	/** Recreates the shared demo records. Does nothing without DEMO_MODE=true, or in a database that was never seeded. */
	public async resetDemo(): Promise<boolean> {
		if (!isDemoMode() || !(await this.connection.collection('users').findOne({ isDemo: true }))) return false;
		await resetDemoData(this.connection, siteUrl());
		this.logger.log('Demo data reset');
		return true;
	}

	/**
	 * Marks expired quotes as EXPIRED. Only PENDING quotes are touched, so ACCEPTED, REJECTED and CANCELLED quotes
	 * never change. Safe to run twice: the second run finds nothing left to change.
	 * (The API also refuses to accept an expired quote even if this job has not run yet.)
	 */
	public async expireQuotes(now: Date = new Date()): Promise<number> {
		const filter = expiredPendingQuotesFilter(now);
		const candidates: any[] = await this.quoteModel.find(filter).select('_id').lean().exec();
		let count = 0;
		for (const { _id } of candidates) {
			// One by one, still with the filter: each quote is claimed once, so each side is told exactly once.
			const quote: any = await this.quoteModel.findOneAndUpdate({ _id, ...filter }, { $set: { quoteStatus: 'EXPIRED' } }).lean().exec();
			if (!quote) continue;
			count++;
			try {
				await this.tellQuoteExpired(quote);
			} catch (err) {
				this.logger.error(`Could not notify about quote ${_id}: ${err.message}`);
			}
		}
		this.logger.log(`Expired quotes marked: ${count}`);
		return count;
	}

	/** Saved directly: the batch app has no websocket, the pages show these on their next refresh. */
	private async tellQuoteExpired(quote: any): Promise<void> {
		const job: any = await this.connection.collection('serviceRequests').findOne({ _id: quote.quoteServiceReqId });
		if (!job) return;
		const org: any = await this.connection.collection('organizations').findOne({ _id: quote.quoteProviderOrgId });
		const at = new Date();
		await this.connection
			.collection('notifications')
			.insertMany(expiredQuoteNotices(quote, job, org?.organizationName || 'a provider').map((n) => ({ ...n, read: false, createdAt: at, updatedAt: at })));
	}
}
