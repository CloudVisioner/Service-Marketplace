/**
 * The only thing the rest of the code knows about an AI vendor. To switch from Gemini later, write another class
 * with this interface and change the one line in ai-assistant.module.ts.
 */
export interface LlmRequest {
	/** Fixed rules written by us. */
	system: string;
	/** The data block (buyer text or provider summaries). Always treated as data by the prompts. */
	user: string;
	maxOutputTokens?: number;
	/** Total time for the call, retries included. */
	timeoutMs: number;
}

export interface LlmResponse {
	/** Raw model text (we asked for JSON, but never trust it). */
	text: string;
	model: string;
	promptTokens?: number;
	outputTokens?: number;
	totalTokens?: number;
}

export type LlmErrorCode = 'not_configured' | 'rate_limited' | 'timeout' | 'unavailable' | 'bad_response';

export class LlmError extends Error {
	constructor(
		public readonly code: LlmErrorCode,
		message?: string,
	) {
		super(message || code);
	}
}

export interface LlmProvider {
	readonly name: string;
	generateJson(request: LlmRequest): Promise<LlmResponse>;
}

export const LLM_PROVIDER = 'LLM_PROVIDER';
