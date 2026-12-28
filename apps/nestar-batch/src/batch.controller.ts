/** When the scheduled jobs run: quotes hourly, sandboxes every 10 minutes, demo reset at 04:00. */
import { Controller, Logger } from '@nestjs/common';
import { Cron, CronExpression, Timeout } from '@nestjs/schedule';
import { BatchService } from './batch.service';
import { BATCH_EXPIRE_QUOTES, BATCH_RESET_DEMO, BATCH_CLEAN_SANDBOXES } from './lib/config';

@Controller()
export class BatchController {
	private readonly logger = new Logger('BatchController');

	constructor(private readonly batchService: BatchService) {}

	/** Catch up right after a start or restart. */
	@Timeout(5000)
	async onStart() {
		this.logger.debug('BATCH SERVER READY');
		await this.expireQuotes();
		await this.cleanupSandboxes();
	}

	/** Every 10 minutes. */
	@Cron(CronExpression.EVERY_10_MINUTES, { name: BATCH_CLEAN_SANDBOXES })
	async cleanupSandboxes() {
		try {
			await this.batchService.cleanupSandboxes();
		} catch (err) {
			this.logger.error(err);
		}
	}

	/** Once a day. */
	@Cron(CronExpression.EVERY_DAY_AT_4AM, { name: BATCH_RESET_DEMO })
	async resetDemo() {
		try {
			await this.batchService.resetDemo();
		} catch (err) {
			this.logger.error(err);
		}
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
