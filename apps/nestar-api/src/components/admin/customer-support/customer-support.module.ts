import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import CSCenterContentSchema from '../../../schemas/CSCenterContent.model';
import CSFAQSchema from '../../../schemas/CSFAQ.model';
import SupportRequestSchema from '../../../schemas/SupportRequest.model';
import { CustomerSupportService } from './customer-support.service';

@Module({
	imports: [
		MongooseModule.forFeature([
			{ name: 'CSCenterContent', schema: CSCenterContentSchema },
			{ name: 'CSFAQ', schema: CSFAQSchema },
			{ name: 'SupportRequest', schema: SupportRequestSchema },
		]),
	],
	providers: [CustomerSupportService],
	exports: [CustomerSupportService],
})
export class CustomerSupportModule {}

