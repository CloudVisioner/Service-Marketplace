/** GraphQL entry point of the AI request assistant. */
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { AuthUser } from '../auth/decorators/authUser.decorator';
import { UserRole } from '../../libs/enums/user.enum';
import { AiAssistantService } from './ai-assistant.service';
import { AiFillJobFormInput, AiFillJobFormResult } from '../../libs/dto/ai-assistant/ai-assistant';

@Resolver()
export class AiAssistantResolver {
	constructor(private readonly aiService: AiAssistantService) {}

	/** Buyers only. Suggests form fields, questions and providers. It never creates or posts a job. */
	@Roles(UserRole.BUYER)
	@UseGuards(AuthGuard, RolesGuard)
	@Mutation(() => AiFillJobFormResult)
	public async aiFillJobForm(
		@Args('input') input: AiFillJobFormInput,
		@AuthUser() user: any,
	): Promise<AiFillJobFormResult> {
		return await this.aiService.fillJobForm(String(user._id), input.text, !!user.isDemo);
	}
}
