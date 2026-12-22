import { Field, InputType, Int, ObjectType, Float } from '@nestjs/graphql';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

@InputType()
export class AiFillJobFormInput {
	@IsNotEmpty()
	@IsString()
	@MaxLength(1000)
	@Field(() => String)
	text: string;
}

/** Only the real post-job form fields. Anything the buyer did not say is null. */
@ObjectType()
export class AiJobFields {
	@Field(() => String, { nullable: true }) title?: string;
	@Field(() => String, { nullable: true }) description?: string;
	@Field(() => String, { nullable: true }) category?: string;
	@Field(() => String, { nullable: true }) subCategory?: string;
	@Field(() => Int, { nullable: true }) budgetUsd?: number;
	@Field(() => String, { nullable: true }) deadline?: string;
	@Field(() => String, { nullable: true }) urgency?: string;
	@Field(() => [String], { nullable: true }) skills?: string[];
}

@ObjectType()
export class AiProviderMatch {
	@Field(() => String) orgId: string;
	@Field(() => String) name: string;
	@Field(() => String, { nullable: true }) avatar?: string;
	@Field(() => String, { nullable: true }) serviceTitle?: string;
	@Field(() => String, { nullable: true }) city?: string;
	@Field(() => String, { nullable: true }) country?: string;
	@Field(() => Float, { nullable: true }) rating?: number;
	/** One short reason from the AI. Null when the AI was not available (database order only). */
	@Field(() => String, { nullable: true }) reason?: string;
}

@ObjectType()
export class AiFillJobFormResult {
	@Field(() => AiJobFields) fields: AiJobFields;
	@Field(() => [String]) questions: string[];
	@Field(() => [AiProviderMatch]) providers: AiProviderMatch[];
	/** Why the list is empty or short, in plain words. */
	@Field(() => String, { nullable: true }) providersMessage?: string;
	@Field(() => Boolean) providersExplainedByAi: boolean;
	@Field(() => String, { nullable: true }) location?: string;
}
