/** GraphQL entry points for quotes, with the role checks. */
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { QuoteService } from './quote.service';
import { QuoteQueryService } from './quote-query.service';
import { QuoteDecisionService } from './quote-decision.service';
import { Quote } from '../../libs/dto/quote/quote';
import { QuoteInput } from '../../libs/dto/quote/quote.input';
import { QuoteUpdate } from '../../libs/dto/quote/quote.update';
import { AcceptQuoteResponse } from '../../libs/dto/quote/accept-quote-response';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthUser } from '../auth/decorators/authUser.decorator';
import { UserRole } from '../../libs/enums/user.enum';
import { ObjectId } from 'mongoose';
import { shapeIntoMongoObjectId } from '../../libs/config';

@Resolver()
export class QuoteResolver {
	constructor(
		private readonly quoteService: QuoteService,
		private readonly quoteQueryService: QuoteQueryService,
		private readonly quoteDecisionService: QuoteDecisionService,
	) {}

	@Roles(UserRole.PROVIDER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => Quote)
	public async createQuote(
		@Args('orgId') orgId: string,
		@Args('input') input: QuoteInput,
		@AuthUser('_id') userId: ObjectId,
	): Promise<Quote> {
		const orgIdObj = shapeIntoMongoObjectId(orgId);
		return await this.quoteService.createQuote(orgIdObj, userId, input);
	}

	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => AcceptQuoteResponse)
	public async acceptQuote(
		@Args('quoteId') quoteId: string,
		@AuthUser('_id') userId: ObjectId,
	): Promise<AcceptQuoteResponse> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);
		const result = await this.quoteDecisionService.acceptQuote(quoteIdObj, userId);
		return {
			quote: result.quote,
			serviceRequest: result.serviceRequest,
			order: result.order,
		};
	}

	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => Quote)
	public async rejectQuote(
		@Args('quoteId') quoteId: string,
		@AuthUser('_id') userId: ObjectId,
	): Promise<Quote> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);
		return await this.quoteDecisionService.rejectQuote(quoteIdObj, userId);
	}

	@UseGuards(AuthGuard)
	@Query(() => [Quote])
	public async getQuotesByRequest(
		@Args('requestId') requestId: string,
		@AuthUser('_id') userId: ObjectId,
	): Promise<Quote[]> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);
		return await this.quoteQueryService.getQuotesByRequest(requestIdObj, userId);
	}

	@UseGuards(AuthGuard)
	@Query(() => [Quote])
	public async getQuotesByOrganization(
		@Args('orgId') orgId: string,
		@AuthUser('_id') userId: ObjectId,
		@AuthUser('userRole') userRole: string,
	): Promise<Quote[]> {
		const orgIdObj = shapeIntoMongoObjectId(orgId);
		return await this.quoteQueryService.getQuotesByOrganization(orgIdObj, userId, userRole);
	}

	@Roles(UserRole.PROVIDER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => Quote)
	public async updateQuote(
		@Args('input') input: QuoteUpdate,
		@AuthUser('_id') userId: ObjectId,
	): Promise<Quote> {
		const quoteIdObj = shapeIntoMongoObjectId(input.quoteId);
		return await this.quoteService.updateQuote(quoteIdObj, userId, input);
	}

	@Roles(UserRole.PROVIDER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => Quote)
	public async deleteQuote(
		@Args('quoteId') quoteId: string,
		@AuthUser('_id') userId: ObjectId,
	): Promise<Quote> {
		const quoteIdObj = shapeIntoMongoObjectId(quoteId);
		return await this.quoteService.deleteQuote(quoteIdObj, userId);
	}

	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Query(() => [Quote])
	public async getProvidersQuote(
		@Args('requestId') requestId: string,
		@AuthUser('_id') userId: ObjectId,
	): Promise<Quote[]> {
		const requestIdObj = shapeIntoMongoObjectId(requestId);
		return await this.quoteQueryService.getProvidersQuote(requestIdObj, userId);
	}

}
