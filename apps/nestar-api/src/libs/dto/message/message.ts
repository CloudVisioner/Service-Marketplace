import { Field, InputType, Int, ObjectType } from '@nestjs/graphql';
import { IsMongoId, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { CHAT_MAX_LENGTH } from '../../../schemas/ChatMessage.model';

@InputType()
export class ChatSendInput {
	@IsNotEmpty()
	@IsMongoId()
	@Field(() => String)
	quoteId: string;

	@IsString()
	@IsNotEmpty()
	@MaxLength(CHAT_MAX_LENGTH)
	@Field(() => String)
	text: string;
}

@ObjectType()
export class ChatLine {
	@Field(() => String)
	_id: string;

	@Field(() => String)
	text: string;

	@Field(() => Boolean)
	mine: boolean;

	@Field(() => Date)
	createdAt: Date;
}

@ObjectType()
export class ChatConversation {
	@Field(() => String)
	quoteId: string;

	/** Title of the job. */
	@Field(() => String)
	title: string;

	/** Company name of the other side. */
	@Field(() => String)
	otherName: string;

	@Field(() => Boolean)
	canSend: boolean;

	@Field(() => [ChatLine])
	messages: ChatLine[];
}

@ObjectType()
export class ChatThread {
	@Field(() => String)
	quoteId: string;

	@Field(() => String)
	title: string;

	@Field(() => String)
	otherName: string;

	@Field(() => String)
	lastText: string;

	@Field(() => Date)
	lastAt: Date;

	@Field(() => Int)
	unread: number;
}
