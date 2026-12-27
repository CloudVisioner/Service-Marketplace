import { Field, InputType } from '@nestjs/graphql';
import { IsPositive, IsNotEmpty } from 'class-validator';
import { ObjectId } from 'mongoose';

@InputType()
export class QuoteInput {
	@IsNotEmpty()
	@Field(() => String)
	quoteServiceReqId: ObjectId;

	@IsNotEmpty()
	@Field(() => String)
	quoteMessage: string;

	@IsNotEmpty()
	@IsPositive()
	@Field(() => Number)
	quoteAmount: number;

	@IsNotEmpty()
	@Field(() => Date)
	quoteValidUntil: Date;
}
