import { Controller, Logger } from '@nestjs/common';
import { Cron, CronExpression, Timeout } from '@nestjs/schedule';
import { BatchService } from './batch.service';
import { BATCH_EXPIRE_QUOTES } from './lib/config';

@Controller()
export class BatchController {
	private readonly logger = new Logger('BatchController');

	constructor(private readonly batchService: BatchService) {}

	/** Catch up right after a start or restart. */
	@Timeout(5000)
	async onStart() {
		this.logger.debug('BATCH SERVER READY');
		await this.expireQuotes();
	}

	/** Every hour. */
	@Cron(CronExpression.EVERY_HOUR, { name: BATCH_EXPIRE_QUOTES })
	async expireQuotes() {
		try {
			await this.batchService.expireQuotes();
		} catch (err) {
			this.logger.error(err);
		}
	}
}
