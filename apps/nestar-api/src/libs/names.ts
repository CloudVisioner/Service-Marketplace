/**
 * Company and profile names: no lone Korean letters (ㄱ-ㅎ, ㅏ-ㅣ outside a syllable), spaces tidied,
 * at least 2 letters or digits. The website checks the same (frontend libs/utils/name.ts).
 */
import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { ValidateBy } from 'class-validator';
import { currentSandbox } from '../demo/sandbox-context';
import { demoSuffix, hideDemoSuffix } from '../demo/demo-suffix';

export const MSG_NAME_LONE_LETTERS = 'The name has unfinished Korean letters (such as ㄱ or ㅏ). Please type full syllables.';
export const MSG_NAME_TOO_SHORT = 'The name must have at least 2 letters or numbers.';

/** NFC first: a syllable typed as separate parts (NFD, common from macOS) becomes one character. */
export const cleanName = (name: string): string => name.normalize('NFC').replace(/\s+/g, ' ').trim();

const LONE_JAMO = /[\u1100-\u11FF\u3131-\u318E\uA960-\uA97F\uD7B0-\uD7FF\uFFA0-\uFFDC]/;

export function nameError(name: string): string | null {
	if (LONE_JAMO.test(name)) return MSG_NAME_LONE_LETTERS;
	if ((name.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 2) return MSG_NAME_TOO_SHORT;
	return null;
}

/** What the visitor typed: without the demo's hidden code. */
const typed = (value: unknown): string => {
	const sandboxId = currentSandbox();
	const name = cleanName(String(value));
	return sandboxId ? hideDemoSuffix(name, sandboxId) : name;
};

const check = () =>
	ValidateBy({
		name: 'realName',
		validator: {
			validate: (value) => typeof value === 'string' && !nameError(typed(value)),
			defaultMessage: (args) => nameError(typed(args?.value ?? '')) ?? MSG_NAME_TOO_SHORT,
		},
	});

/** For a person's profile name. */
export const IsPersonName = () => applyDecorators(Transform(({ value }) => (typeof value === 'string' ? cleanName(value) : value)), check());

/**
 * For a company name. In a demo sandbox the stored name keeps the sandbox's short code (company names are unique),
 * although the visitor never sees it: put it back on whatever they save.
 */
export const IsCompanyName = () =>
	applyDecorators(
		Transform(({ value }) => {
			if (typeof value !== 'string') return value;
			const sandboxId = currentSandbox();
			const name = typed(value);
			return sandboxId && !nameError(name) ? name + demoSuffix(sandboxId) : name;
		}),
		check(),
	);
