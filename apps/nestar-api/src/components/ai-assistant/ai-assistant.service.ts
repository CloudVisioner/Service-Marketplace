/** AI request assistant: turns the buyer's text into form fields and suggests up to 3 providers. It never posts anything. */
import { HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { blockedOrgIds } from '../../libs/account-status';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AttemptLimiter } from '../../libs/security';
import { currentSandbox } from '../../demo/sandbox-context';
import { MSG_DEMO_AI_USED, takeAiFill } from '../../demo/sandbox';
import { AiFillJobFormResult, AiProviderMatch } from '../../libs/dto/ai-assistant/ai-assistant';
import { LLM_PROVIDER, LlmError, LlmProvider, LlmResponse } from './llm-provider';
import {
	EXTRACT_SYSTEM,
	ExtractionResult,
	InputError,
	MATCH_SYSTEM,
	SERVER_TEXT,
	isKorean,
	ProviderSummary,
	buildExtractUser,
	buildMatchUser,
	cleanInput,
	parseModelJson,
	plainText,
	todayIso,
	validateExtraction,
	validatePicks,
} from './ai-output';

export const AI_REQUESTS_PER_HOUR = 10;
export const AI_DEMO_REQUESTS_PER_HOUR = 20; // for all demo visitors together
export const MSG_DEMO_LIMIT = 'Demo limit reached, try again later';
export const AI_TIMEOUT_MS = 15000;
export const MSG_AI_BUSY = 'AI is busy, please fill the form yourself.';
export const MSG_AI_OVER_LIMIT = 'The AI is over its free limit right now. Please fill the form yourself or try again in a few minutes.';
export const MSG_USER_LIMIT = `You used ${AI_REQUESTS_PER_HOUR} AI requests in the last hour. Please fill the form yourself or try again later.`;

/** One limiter for the whole API process: every click counts for the user. In memory (resets on restart). */
export const aiUserLimiter = new AttemptLimiter(60 * 60 * 1000);

@Injectable()
export class AiAssistantService {
	private readonly logger = new Logger('AiAssistant');

	constructor(
		@Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
		@InjectModel('Organization') private readonly orgModel: Model<any>,
		@InjectModel('AiCallLog') private readonly logModel: Model<any>,
	) {}

	/** Buyer text in, form fields + questions + up to 3 providers out. Never posts anything. */
	async fillJobForm(userId: string, rawText: string, isDemo = false, now: Date = new Date()): Promise<AiFillJobFormResult> {
		let text: string;
		try {
			text = cleanInput(rawText);
		} catch (err) {
			await this.log(userId, 'extract', { status: 'invalid_input' });
			throw new HttpException(err instanceof InputError ? err.message : 'Invalid text.', HttpStatus.BAD_REQUEST);
		}

		const key = isDemo ? 'ai:demo' : `ai:${userId}`;
		if (aiUserLimiter.count(key) >= (isDemo ? AI_DEMO_REQUESTS_PER_HOUR : AI_REQUESTS_PER_HOUR)) {
			await this.log(userId, 'extract', { status: 'rate_limited' });
			throw new HttpException(isDemo ? MSG_DEMO_LIMIT : MSG_USER_LIMIT, HttpStatus.TOO_MANY_REQUESTS);
		}
		const sandboxId = currentSandbox();
		if (sandboxId && !(await takeAiFill(this.logModel.db, sandboxId))) {
			await this.log(userId, 'extract', { status: 'rate_limited' });
			throw new HttpException(MSG_DEMO_AI_USED, HttpStatus.TOO_MANY_REQUESTS);
		}
		aiUserLimiter.fail([key]); // counted before the call, so parallel clicks cannot slip through

		const today = todayIso(now);
		const extraction = await this.extract(userId, text, today);

		const { providers, message, explained } = await this.matchProviders(userId, extraction);

		return {
			fields: { ...extraction.fields },
			questions: extraction.questions,
			providers,
			providersMessage: message,
			providersExplainedByAi: explained,
			location: extraction.location,
		};
	}

	// -----------------------------------------------------------------------------------------------------------
	private async extract(userId: string, text: string, today: string): Promise<ExtractionResult> {
		const res = await this.call(userId, 'extract', {
			system: EXTRACT_SYSTEM,
			user: buildExtractUser(text, today),
			maxOutputTokens: 1200,
		});
		const json = parseModelJson(res.text);
		if (!json) {
			await this.log(userId, 'extract', { status: 'error', errorCode: 'bad_json' }, res, true);
			throw new HttpException(MSG_AI_BUSY, HttpStatus.SERVICE_UNAVAILABLE);
		}
		return validateExtraction(json, today, isKorean(text));
	}

	/** Calls the model, logs the call (without any text), and turns errors into the two user messages. */
	private async call(userId: string, kind: 'extract' | 'match', req: { system: string; user: string; maxOutputTokens?: number }): Promise<LlmResponse> {
		const started = Date.now();
		try {
			const res = await this.llm.generateJson({ ...req, timeoutMs: AI_TIMEOUT_MS });
			await this.log(userId, kind, { status: 'success', durationMs: Date.now() - started }, res);
			return res;
		} catch (err) {
			const code = err instanceof LlmError ? err.code : 'unknown';
			await this.log(userId, kind, { status: 'error', errorCode: code, durationMs: Date.now() - started });
			this.logger.warn(`AI call failed (${kind}): ${code}`);
			if (code === 'rate_limited') throw new HttpException(MSG_AI_OVER_LIMIT, HttpStatus.TOO_MANY_REQUESTS);
			throw new HttpException(MSG_AI_BUSY, HttpStatus.SERVICE_UNAVAILABLE);
		}
	}

	private async log(
		userId: string,
		kind: 'extract' | 'match',
		data: { status: string; errorCode?: string; durationMs?: number },
		res?: LlmResponse,
		_extra?: boolean,
	): Promise<void> {
		try {
			await this.logModel.create({
				userId,
				kind,
				provider: this.llm.name,
				model: res?.model,
				...data,
				promptTokens: res?.promptTokens,
				outputTokens: res?.outputTokens,
				totalTokens: res?.totalTokens,
			});
		} catch {
			// logging must never break the feature
		}
	}

	// -----------------------------------------------------------------------------------------------------------
	// Matching
	// -----------------------------------------------------------------------------------------------------------
	/** Step 1: MongoDB filter (max 10). Step 2: the AI picks 3 and explains. If the AI fails: top 3 of step 1. */
	async matchProviders(userId: string, ex: ExtractionResult): Promise<{ providers: AiProviderMatch[]; message?: string; explained: boolean }> {
		const { category, subCategory, skills, budgetUsd } = ex.fields;
		if (!category && !subCategory && !(skills && skills.length)) {
			return { providers: [], message: SERVER_TEXT[ex.korean ? 'ko' : 'en'].needService, explained: false };
		}

		const candidates = await this.findCandidates(ex);
		if (candidates.length === 0) {
			return { providers: [], message: SERVER_TEXT[ex.korean ? 'ko' : 'en'].noProvider, explained: false };
		}

		const ids = candidates.map((c) => String(c._id));
		const summaries = candidates.map(toSummary);
		let picks = validatePicks(null, ids);
		try {
			const res = await this.call(userId, 'match', {
				system: MATCH_SYSTEM,
				user: buildMatchUser({ category, subCategory, skills, budgetUsd, location: ex.location, title: ex.fields.title, language: ex.korean ? 'Korean' : 'English' }, summaries),
				maxOutputTokens: 800,
			});
			picks = validatePicks(parseModelJson(res.text), ids);
		} catch {
			// Gemini failed: the database order stays (no reasons). The form part already worked.
		}

		const byId = new Map(candidates.map((c) => [String(c._id), c]));
		const providers: AiProviderMatch[] = picks.picks.map((p) => {
			const o = byId.get(p.id)!;
			return {
				orgId: p.id,
				name: o.organizationName,
				avatar: o.organizationImage || o.avatar || undefined,
				serviceTitle: plainText(o.serviceTitle, 80),
				city: o.orgCity || undefined,
				country: o.orgCountry || undefined,
				rating: typeof o.orgAverageRating === 'number' && o.orgAverageRating > 0 ? o.orgAverageRating : undefined,
				reason: p.reason,
			};
		});
		return { providers, explained: picks.aiUsed };
	}

	async findCandidates(ex: ExtractionResult): Promise<any[]> {
		const { category, subCategory, skills, budgetUsd } = ex.fields;
		const match: any[] = [];
		if (category) match.push({ categoryId: category });
		if (subCategory) match.push({ subCategory });
		if (skills && skills.length) match.push({ orgSkills: { $in: skills.map((s) => new RegExp(`^${escapeRegex(s)}$`, 'i')) } });

		const and: any[] = [{ _id: { $nin: await blockedOrgIds(this.orgModel.db) } }, { orgType: 'SERVICE_PROVIDER' }, { orgStatus: { $in: ['ACTIVE', 'APPROVED'] } }, { $or: match }];
		if (budgetUsd !== undefined) and.push({ $or: [{ minProjectSize: { $lte: budgetUsd } }, { minProjectSize: { $exists: false } }, { minProjectSize: null }] });
		if (ex.location) {
			const rx = new RegExp(`^${escapeRegex(ex.location.split(',')[0].trim())}$`, 'i');
			and.push({ $or: [{ orgCity: rx }, { orgCountry: rx }] });
		}
		return this.orgModel
			.find({ $and: and })
			.sort({ orgAverageRating: -1, orgTotalProjects: -1, _id: 1 })
			.limit(10)
			.lean()
			.exec();
	}
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function toSummary(o: any): ProviderSummary {
	return {
		id: String(o._id),
		name: String(o.organizationName || '').slice(0, 80),
		industry: plainText(o.organizationIndustry, 60),
		about: plainText(o.bio || o.organizationDescription, 200),
		categories: o.categoryId?.slice(0, 4),
		subCategories: o.subCategory?.slice(0, 6),
		skills: (o.orgSkills || []).slice(0, 8).map((s: string) => String(s).slice(0, 30)),
		city: o.orgCity,
		country: o.orgCountry,
		hourlyRate: o.organizationHourlyRate || undefined,
		minProjectSize: o.minProjectSize || undefined,
		rating: o.orgAverageRating > 0 ? o.orgAverageRating : undefined,
		completedProjects: o.orgTotalProjects || undefined,
	};
}
