import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import OrganizationSchema from '../../schemas/Organization.model';
import UserSchema from '../../schemas/User.model';
import RatingSchema from '../../schemas/Rating.model';
import { OrganizationMarketService } from './organization-market.service';
import { BuyerOrganizationService } from './buyer-organization.service';
import { ProviderOrganizationService } from './provider-organization.service';
import { OrganizationService } from './organization.service';
import { OrganizationResolver } from './organization.resolver';
import { AuthModule } from '../auth/auth.module';
import { LikeModule } from '../like/like.module';

@Module({
	imports: [
		MongooseModule.forFeature([
			{
				name: 'Organization',
				schema: OrganizationSchema,
			},
			{
				name: 'User',
				schema: UserSchema,
			},
			{
				name: 'Rating',
				schema: RatingSchema,
			},
		]),
		AuthModule,
		LikeModule,
	],
	providers: [OrganizationResolver, OrganizationService, OrganizationMarketService, BuyerOrganizationService, ProviderOrganizationService],
	exports: [OrganizationService],
})
export class OrganizationModule {}
