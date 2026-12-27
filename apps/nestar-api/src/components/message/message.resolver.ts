import { UseGuards } from '@nestjs/common';
import { Args, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { AuthGuard } from '../auth/guards/auth.guard';
import { AuthUser } from '../auth/decorators/authUser.decorator';
import { ChatConversation, ChatLine, ChatSendInput, ChatThread } from '../../libs/dto/message/message';
import { MessageService } from './message.service';

/** Private chat between the buyer and the provider of one quote. */
@Resolver()
export class MessageResolver {
	constructor(private readonly messageService: MessageService) {}

	@UseGuards(AuthGuard)
	@Query(() => [ChatThread])
	public async getChatThreads(@AuthUser('_id') userId: string): Promise<ChatThread[]> {
		return this.messageService.getThreads(userId);
	}

	@UseGuards(AuthGuard)
	@Query(() => ChatConversation)
	public async getChatConversation(@Args('quoteId') quoteId: string, @AuthUser('_id') userId: string): Promise<ChatConversation> {
		return this.messageService.getConversation(userId, quoteId);
	}

	@UseGuards(AuthGuard)
	@Query(() => Int)
	public async getUnreadChatCount(@AuthUser('_id') userId: string): Promise<number> {
		return this.messageService.unreadCount(userId);
	}

	@UseGuards(AuthGuard)
	@Mutation(() => ChatLine)
	public async sendChatMessage(@Args('input') input: ChatSendInput, @AuthUser('_id') userId: string): Promise<ChatLine> {
		return this.messageService.send(userId, input.quoteId, input.text);
	}

	@UseGuards(AuthGuard)
	@Mutation(() => Int)
	public async markChatRead(@Args('quoteId') quoteId: string, @AuthUser('_id') userId: string): Promise<number> {
		return this.messageService.markRead(userId, quoteId);
	}
}
