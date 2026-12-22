import { Injectable } from '@nestjs/common';
import { LlmError, LlmProvider, LlmRequest, LlmResponse } from './llm-provider';

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * Google Gemini over plain REST (no vendor package). Key: GEMINI_API_KEY, model: GEMINI_MODEL, both from the
 * environment, read at call time. The key goes in a header and never leaves the server. Errors never contain it.
 */
@Injectable()
export class GeminiProvider implements LlmProvider {
	readonly name = 'gemini';

	async generateJson(request: LlmRequest): Promise<LlmResponse> {
		const key = (process.env.GEMINI_API_KEY || '').trim();
		const model = (process.env.GEMINI_MODEL || '').trim();
		if (!key || !model) throw new LlmError('not_configured', 'GEMINI_API_KEY or GEMINI_MODEL is not set');

		const started = Date.now();
		const signal = AbortSignal.timeout(request.timeoutMs);
		const body = JSON.stringify({
			systemInstruction: { parts: [{ text: request.system }] },
			contents: [{ role: 'user', parts: [{ text: request.user }] }],
			generationConfig: {
				temperature: 0,
				responseMimeType: 'application/json',
				maxOutputTokens: request.maxOutputTokens ?? 1024,
				// 2.5 Flash "thinks" for seconds by default; extraction does not need it and we have 15 seconds.
				...(/^gemini-2\.5-flash$/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
			},
		});

		// One quick retry on "overloaded" (503/500), only while there is time left.
		for (let attempt = 0; attempt < 2; attempt++) {
			let res: Response;
			try {
				res = await fetch(`${BASE_URL}/${encodeURIComponent(model)}:generateContent`, {
					method: 'POST',
					signal,
					headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
					body,
				});
			} catch (err: any) {
				if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new LlmError('timeout');
				throw new LlmError('unavailable', 'network error');
			}

			if (res.status === 429) throw new LlmError('rate_limited');
			if ((res.status === 503 || res.status === 500) && attempt === 0 && Date.now() - started < request.timeoutMs / 2) {
				await new Promise((r) => setTimeout(r, 600));
				continue;
			}
			if (!res.ok) throw new LlmError('unavailable', `HTTP ${res.status}`);

			let json: any;
			try {
				json = await res.json();
			} catch {
				throw new LlmError('bad_response', 'not JSON');
			}
			const text = json?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text ?? '').join('') ?? '';
			if (!text) throw new LlmError('bad_response', 'empty answer');
			const u = json?.usageMetadata;
			return {
				text,
				model,
				promptTokens: u?.promptTokenCount,
				outputTokens: u?.candidatesTokenCount,
				totalTokens: u?.totalTokenCount,
			};
		}
		throw new LlmError('unavailable', 'overloaded');
	}
}
