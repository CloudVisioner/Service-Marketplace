import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import OrganizationSchema from '../../schemas/Organization.model';
import AiCallLogSchema from '../../schemas/AiCallLog.model';
import { AuthModule } from '../auth/auth.module';
import { AiAssistantService } from './ai-assistant.service';
import { AiAssistantResolver } from './ai-assistant.resolver';
import { GeminiProvider } from './gemini.provider';
import { LLM_PROVIDER } from './llm-provider';

@Module({
	imports: [
		MongooseModule.forFeature([
			{ name: 'Organization', schema: OrganizationSchema },
			{ name: 'AiCallLog', schema: AiCallLogSchema },
		]),
		AuthModule,
	],
	// To switch AI vendor: write another class with the LlmProvider interface and put it here.
	providers: [AiAssistantService, AiAssistantResolver, { provide: LLM_PROVIDER, useClass: GeminiProvider }],
})
export class AiAssistantModule {}
