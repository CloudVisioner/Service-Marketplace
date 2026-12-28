import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import ServiceRequestSchema from '../../schemas/ServiceRequest.model';
import OrganizationSchema from '../../schemas/Organization.model';
import UserSchema from '../../schemas/User.model';
import QuoteSchema from '../../schemas/Quote.model';
import { BuyerServiceRequestService } from './buyer-service-request.service';
import { ServiceRequestQueryService } from './service-request-query.service';
import { ServiceRequestService } from './service-request.service';
import { ServiceRequestResolver } from './service-request.resolver';
import { AuthModule } from '../auth/auth.module';
import { OrganizationModule } from '../organization/organization.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
	imports: [
		MongooseModule.forFeature([
			{
				name: 'ServiceRequest',
				schema: ServiceRequestSchema,
			},
			{
				name: 'Organization',
				schema: OrganizationSchema,
			},
			{
				name: 'User',
				schema: UserSchema,
			},
			{
				name: 'Quote',
				schema: QuoteSchema,
			},
		]),
		AuthModule,
		OrganizationModule,
		NotificationModule,
	],
	providers: [ServiceRequestResolver, ServiceRequestService, ServiceRequestQueryService, BuyerServiceRequestService],
	exports: [ServiceRequestService, ServiceRequestQueryService],
})
export class ServiceRequestModule {}
